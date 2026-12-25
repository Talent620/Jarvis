import { formatGoalProgress, isGoalProgressRequest } from "./lib/goalProgress";
import { loadGoalsNewestFirst } from "./lib/goalRuntime";
import { handleVoiceOrChatGoalCommand } from "./lib/goalVoiceBridge";
import { getActiveGoalIds, stopAllGoals } from "./lib/goalControl";
import { isStopCommand } from "./lib/controlCommand";
import { parseLocalToolCommand } from "./lib/localToolCommands";
import { runTool } from "./lib/tools";
import { Bell, ChevronLeft, ChevronRight, Columns3, Download, EyeOff, HelpCircle, LayoutGrid, Orbit, PanelBottom, PanelRight, Phone, Plus, Settings, ShieldCheck, Sliders, Sparkles, Square } from "lucide-react";
import { applyInterfaceCommand } from "./lib/interfaceMode";
import { Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { lazyWithRetry } from "./lib/faultShield";
import type { CommandItem } from "./lib/commandPalette";
import type { GrowthContext } from "./lib/growthContext";
import type { SettingsTab } from "./lib/settingsModel";
import Orb, { type OrbState } from "./components/Orb";
const Hologram = lazyWithRetry(() => import("./components/Hologram"));
const AetherLivingAvatar = lazyWithRetry(() => import("./components/AetherLivingAvatar"));
import Conversation from "./components/Conversation";
import Composer from "./components/Composer";
import CommandRail, { type SplitTab } from "./components/CommandRail";
const SplitWorkspace = lazyWithRetry(() => import("./components/SplitWorkspace"));
const NeuralGalaxy = lazyWithRetry(() => import("./components/NeuralGalaxy"));
const IntegrationsHub = lazyWithRetry(() => import("./components/IntegrationsHub"));
const SettingsPanel = lazyWithRetry(() => import("./components/Settings"));
const Panels = lazyWithRetry(() => import("./components/Panels"));
const LiveOverlay = lazyWithRetry(() => import("./components/LiveOverlay"));
import LiveDock from "./components/LiveDock";
const ChatHistory = lazyWithRetry(() => import("./components/ChatHistory"));
const Projects = lazyWithRetry(() => import("./components/Projects"));
const Journal = lazyWithRetry(() => import("./components/Journal"));
const SalesCrm = lazyWithRetry(() => import("./components/SalesCrm"));
const GrowthDayPanel = lazyWithRetry(() => import("./components/GrowthDayPanel"));
const GoalStatusPanel = lazyWithRetry(() => import("./components/GoalStatusPanel"));
const ForgeWorkspace = lazyWithRetry(() => import("./components/ForgeWorkspace"));
const AetherOmniverseWorkspace = lazyWithRetry(() => import("./components/AetherOmniverseWorkspace"));
const AntigravityK53Panel = lazyWithRetry(() => import("./components/AntigravityK53Panel"));
const DualCortexCockpit = lazyWithRetry(() => import("./components/DualCortexCockpit"));
const UpdateModal = lazyWithRetry(() => import("./components/UpdateModal"));
const FlowCockpit = lazyWithRetry(() => import("./components/FlowCockpit"));
const GuardianSoulModal = lazyWithRetry(() => import("./components/GuardianSoulModal"));
const MoneyHub = lazyWithRetry(() => import("./components/MoneyHub"));
const FinancialDashboard = lazyWithRetry(() => import("./components/FinancialDashboard"));
const Help = lazyWithRetry(() => import("./components/Help"));
const More = lazyWithRetry(() => import("./components/More"));
const Boot = lazyWithRetry(() => import("./components/Boot"));
import BossFab from "./components/BossFab";
const LockScreen = lazyWithRetry(() => import("./components/LockScreen"));
const Onboarding = lazyWithRetry(() => import("./components/Onboarding"));
const needsOnboarding = (): boolean => {
  try {
    return !localStorage.getItem("jarvis.onboarded.v1");
  } catch {
    return false;
  }
};
const LicenseGate = lazyWithRetry(() => import("./components/LicenseGate"));
const UbuntuQrBridgeModal = lazyWithRetry(() => import("./components/UbuntuQrBridgeModal"));
const ModelWarehouseModal = lazyWithRetry(() => import("./components/ModelWarehouseModal"));
import { checkActivation, licenseRequired, licenseStatus, licenseExpiryNudge, type LicenseInfo } from "./lib/license";
const HeadsetMode = lazyWithRetry(() => import("./components/HeadsetMode"));
import { watchHeadset } from "./lib/headset";
import { acquireVoice, releaseVoice } from "./lib/voiceSession";
import { toast, copyWithToast } from "./lib/toast";
import { conversationToMarkdown } from "./lib/exportChat";
import { onScreenRequest } from "./lib/navIntent";
import { uiRouteReducer, initialRoute, canGoBack } from "./lib/uiRoute";
import { pickNowCard } from "./lib/homeViewModel";
import { followUps } from "./lib/followups";
import { PRESETS } from "./lib/prompts";
import { detectDecision, decisionKey, decisionValue, type DecisionCandidate } from "./lib/decisions";
import { isBossSummon } from "./lib/boss";
import { completionReport } from "./lib/completion";
import { useWatchdog } from "./hooks/useWatchdog";
import { valueToday, prettyMinutes } from "./lib/valueLog";
import { clearMemoryAuxCache, forgetMemoryByQuery, listForeverMemories, rememberFact, rememberForever } from "./lib/memory";
import { cancelGraceWindow, getActiveGraceWindows } from "./lib/graceWindow";
import GraceWindowBar from "./components/GraceWindowBar";
import { runSystemDoctor } from "./lib/systemDoctor";
import { runAlwaysReadyBoot } from "./lib/bootCoordinator";
import { computeAutopilotBadge, subscribeAutopilotBadge } from "./lib/autopilotStatus";
import {
  getBrainTelemetrySnapshot,
  runEngineerEyeVision,
  subscribeBrainTelemetry,
  triggerChaosFailoverTest,
} from "./lib/brainTelemetryAndChaos";
import { autoPlanDaily, autoPlanSummary } from "./lib/autoPlan";
import {
  getColabAutoState,
  hasColabApiCredentials,
  maybeAutoStartColabInBackground,
  resumeColabBootIfNeeded,
  stopActiveColabRuntime,
  subscribeColabAutoState,
  syncKeysFromGoogleAccount,
  type ColabAutoState,
} from "./lib/colabAutoLauncher";
import {
  connectModalFromInput,
  getCloudGpuWakePolicy,
  getModalStatus,
  isCloudGpuAutoWakeAllowed,
  isModalServerlessUrl,
  resumeModalWakeIfNeeded,
  setCloudGpuWakePolicy,
  startModalWakeInBackground,
  subscribeModalStatus,
  type ModalRuntimeStatus,
} from "./lib/modalControl";
const ColabAutoControlCard = lazyWithRetry(() => import("./components/ColabAutoControlCard"));
const ModalControlCard = lazyWithRetry(() => import("./components/ModalControlCard"));
import { notifySummary } from "./lib/notifyCenter";
import { startGeneration, cancelGeneration, isCurrent } from "./lib/generation";
import { nextNudge, markShown, type NudgeScreen } from "./lib/proactive";
import { runProactiveNotifications } from "./lib/proactiveNotify";
import { runPredictionCycleOnStore } from "./lib/predictionCycle";
import { refreshResumableGoals } from "./lib/goalResume";
import { recordActiveDay } from "./lib/habit";
import { nextTip, recordTipShown, contextualTipNow, dailyDigestNow, recordDigestShown, type Tip } from "./lib/tips";
const TipBubble = lazyWithRetry(() => import("./components/TipBubble"));
const PermissionDialog = lazyWithRetry(() => import("./components/PermissionDialog"));
import { lockIsSet } from "./lib/lock";

const Gadgets = lazyWithRetry(() => import("./components/Gadgets"));
const HudVision = lazyWithRetry(() => import("./components/HudVision"));
const Studio = lazyWithRetry(() => import("./components/Studio"));
const SystemStatus = lazyWithRetry(() => import("./components/SystemStatus"));
const ArturCloudControl = lazyWithRetry(() => import("./components/ArturCloudControl"));
const JarvisCommandCenter = lazyWithRetry(() => import("./components/JarvisCommandCenter"));
const CostPanel = lazyWithRetry(() => import("./components/CostPanel"));
const MemoryCenter = lazyWithRetry(() => import("./components/MemoryCenter"));
const AuditLog = lazyWithRetry(() => import("./components/AuditLog"));
const SentBox = lazyWithRetry(() => import("./components/SentBox"));
const MarketingWorkspace = lazyWithRetry(() => import("./components/MarketingWorkspace"));
const ImpulsCenter = lazyWithRetry(() => import("./components/ImpulsCenter"));
const AgentWorkspace = lazyWithRetry(() => import("./components/AgentWorkspace"));
const SkillsManagerWorkspace = lazyWithRetry(() => import("./components/SkillsManagerWorkspace"));
const BrowserOperatorWorkspace = lazyWithRetry(() => import("./components/BrowserOperatorWorkspace"));
const ElectronicLabWorkspace = lazyWithRetry(() => import("./components/ElectronicLabWorkspace"));
const IotAndPrintWorkspace = lazyWithRetry(() => import("./components/IotAndPrintWorkspace"));
const WorldBrainWorkspace = lazyWithRetry(() => import("./components/WorldBrainWorkspace"));
const MissionControlWorkspace = lazyWithRetry(() => import("./components/MissionControlWorkspace"));
const PortableProfileCenter = lazyWithRetry(() => import("./components/PortableProfileCenter"));
const ShowcaseWorkspace = lazyWithRetry(() => import("./components/ShowcaseWorkspace"));
const MailCompose = lazyWithRetry(() => import("./components/MailCompose"));
const FAQ = lazyWithRetry(() => import("./components/FAQ"));
const WebStudio = lazyWithRetry(() => import("./components/WebStudio"));
const AdminPanel = lazyWithRetry(() => import("./components/AdminPanel"));
const Cards = lazyWithRetry(() => import("./components/Cards"));
const Transcribe = lazyWithRetry(() => import("./components/Transcribe"));
const Profile = lazyWithRetry(() => import("./components/Profile"));
const TaskHub = lazyWithRetry(() => import("./components/TaskHub"));
const Translator = lazyWithRetry(() => import("./components/Translator"));
const BargainHunter = lazyWithRetry(() => import("./components/BargainHunter"));
const WhereToBuy = lazyWithRetry(() => import("./components/WhereToBuy"));
const ShoppingList = lazyWithRetry(() => import("./components/ShoppingList"));
const Notifications = lazyWithRetry(() => import("./components/Notifications"));
import { loadChats, upsertChat, titleFrom, type ChatSession } from "./lib/chats";
import { mcpManager } from "./lib/mcp";
import { setConsentHandler, setStepListener, unlockFullOwnerAutonomy, type ConsentRequest } from "./lib/permissions";
import { startBackgroundWake } from "./lib/wakeword";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import { resolveBackAction, shouldExitOnBack, hapticTap, type AndroidBackState } from "./lib/androidNative";
import {
  applyHostMagicPairInput,
  consumeStartupMagicPairFromLocation,
  resolveActiveHostBridge,
} from "./lib/hostBridgeResolver";

type PendingConsent = { req: ConsentRequest; resolve: (d: { allow: boolean; remember: boolean }) => void };
import { askJarvis, resolveProvider, hasUsableBrain } from "./lib/brain";
import { askCouncil, councilMembers, type CouncilReply } from "./lib/council";
import { isActionRequest } from "./lib/aiHelpers";
import { isComplex } from "./lib/modelRouter";
import { dueCount } from "./lib/cards";
import { statusFlags } from "./lib/status";
import { buildContext } from "./lib/context";
import { isUncensored, fallbackNotice, shouldAnnounceFallback } from "./lib/providers/registry";
import type { ProviderId } from "./lib/providers/types";
import { enablePrivateMode, findOllamaServer } from "./lib/privateMode";
import { setIncognitoActive, subscribeIncognito } from "./lib/incognitoSession";
import { isPrivateModeCommand, matchUnfilteredCommand, parseReadAloud } from "./lib/modeCommands";
import { PERSONALITY_MODES, parseVoicePersonalityCommand, type PersonalityMode } from "./lib/soulModes";
import { parseNaradaCommand, runExpertCouncil } from "./lib/expertCouncil";
import { parseLiveVisionCommand, runLiveVision } from "./lib/liveVision";
import { missionQueue, parseBackgroundMissionCommand, type QueuedMission } from "./lib/missionQueue";
const Guardian = lazyWithRetry(() => import("./components/Guardian"));
const Mind = lazyWithRetry(() => import("./components/Mind"));
const GoalRunner = lazyWithRetry(() => import("./components/GoalRunner"));
const CommandPalette = lazyWithRetry(() => import("./components/CommandPalette"));
const Recall = lazyWithRetry(() => import("./components/Recall"));
const BossMode = lazyWithRetry(() => import("./components/BossMode"));
import { buildLocalTime, type UpdateInfo } from "./lib/updater";
import { setUpdateActivityBusy, startAutoUpdater, subscribeAutoUpdater } from "./lib/autoUpdater";
import { topPredictions } from "./lib/predict";
import { syncFromSalesOs, shouldAutoSyncSalesOs } from "./lib/salesOs";
import { processPendingSiteOsCommands, subscribeSiteOsEvents } from "./lib/siteOs";
import { createListener, isSpeechSupported, loadVoices, speak, stopSpeaking, checkPinnedVoice, setVoiceUnavailableHandler, type VoiceListener, type VoiceUnavailableInfo } from "./lib/voice";
import { capturePhoto, readImageFile } from "./lib/camera";
import { captureScreen, desktop, isDesktop, watchClipboard } from "./lib/desktop";
const OmniPilotHud = lazyWithRetry<Record<string, never>>(() => import("./components/OmniPilotHud").then((m) => ({ default: m.OmniPilotHud })));
import ScreenBoundary from "./components/ScreenBoundary";
import PromptModal from "./components/PromptModal";
import WorkspaceBreadcrumbs from "./components/workspace/WorkspaceBreadcrumbs";
import WorkspaceStatusBar from "./components/workspace/WorkspaceStatusBar";
import WindowManagerPopover from "./components/workspace/WindowManagerPopover";
import { openModuleSmart, useOpenWindowsList } from "./lib/windowRegistry";
import { openModuleWindowOnPc } from "./lib/desktop";
import ResizeSplitter from "./components/workspace/ResizeSplitter";
import ExecutionPipelineBar from "./components/workspace/ExecutionPipelineBar";
const ContextInspectorPanel = lazyWithRetry(() => import("./components/workspace/ContextInspectorPanel"));
const BottomWorkbenchDrawer = lazyWithRetry(() => import("./components/workspace/BottomWorkbenchDrawer"));
const ModuleHelpDrawer = lazyWithRetry(() => import("./components/workspace/ModuleHelpDrawer"));
import {
  LAYOUT_LIMITS,
  LAYOUT_PRESETS,
  QUICK_ACTION_CATALOG,
  applyLayoutPreset,
  recordRecentUiAction,
  setBottomPanelHeight,
  setBottomPanelOpen,
  setLeftMenuMode,
  setLeftMenuWidth,
  setRightPanelOpen,
  setRightPanelTab,
  setRightPanelWidth,
  setSplitEnabled,
  toggleFocusPreset,
  useAdaptiveLayout,
  type LayoutPresetId,
} from "./lib/adaptiveLayout";
import { screenLabel } from "./lib/workspaceNav";
import { listActions } from "./lib/capabilityGateway";
import { setContextSnapshotMeta } from "./lib/contextSnapshotBuffer";
import {
  omniInvoke,
  toggleTacticalDensity,
  toggleZenStage,
  type ProbeFreeProvidersResult,
} from "./lib/omni/omniClient";
import {
  isDirty,
  readScroll,
  recordVisit,
  saveScroll,
  setDraft,
} from "./lib/workspaceState";
import {
  endLive,
  getConversationSession,
  requestLiveStart,
  sendTextToLive,
  setConversationMode,
  setLiveView,
  useConversationSessionState,
  type ConversationMode,
  type LiveView,
} from "./lib/conversationSession";
import {
  handleAutonomousTaskCommand,
  startAutonomousTask,
  type AutonomousTaskRecord,
} from "./lib/autonomousTasks";
import { requestPrompt } from "./lib/promptDialog";
import { getWeather } from "./lib/weather";
import { buildChiefBriefing, formatBriefing } from "./lib/chiefOfStaff";
import { maybePrewarm, warmNow } from "./lib/prewarm";
import { feedback, buzz, cue } from "./lib/feedback";
import { ensureNotifPerms, notify } from "./lib/notifications";
import { registerIntents, extractColabPairingUrl } from "./lib/intents";
import { COLAB_NOTEBOOK_URL } from "./lib/jarvisLiveClient";
import { primaryKey } from "./lib/keys";
import { resolveGeminiLiveModels } from "./lib/geminiCapabilities";
import {
  checkActiveColabHealth,
  connectColabFromClipboard,
  connectColabFromInput,
  describeActiveBrain,
  disconnectColab,
  dismissClipboardColabSuggestion,
  getColabStatus,
  isColabConfigured,
  subscribeColabStatus,
  tryAutonomousColabDiscovery,
  type ColabRuntimeStatus,
} from "./lib/colabConnect";
import {
  getColabUsageSummary,
  setActualColabBalance,
  setColabBudgetConfig,
  subscribeColabTelemetry,
  type ColabUsageSummary,
} from "./lib/colabTelemetry";
import {
  formatFreshnessAge,
  getLiveModelStatuses,
  probeAllConfiguredModelsLive,
  subscribeLiveModelStatuses,
  type LiveModelsSnapshot,
} from "./lib/liveModelStatus";
import {
  applyQuickModelChoice,
  enableOneClickUnfilteredFreeMode,
  fetchColabModelCatalog,
  listFreeModelPresets,
  listReadyQuickModels,
  switchColabModelLive,
  type ColabCatalogItem,
} from "./lib/modelHub";
import {
  connectAnything,
  looksLikeConnectInput,
  runAutonomousZeroFrictionSetup,
  runSilentBootAutoHeal,
  selectBestWorkingBrainOneClick,
} from "./lib/autoSetup";
import {
  activateBuiltInAiOneClick,
  computeReadinessSnapshot,
  ensureBrainReadyAutomatically,
  evaluateFeatureGate,
  markBrainRuntimeFailure,
  markBrainVerifiedSuccess,
  subscribeReadiness,
  toPlainPolishIssue,
  verifyActiveBrainLive,
  type ReadinessSnapshot,
} from "./lib/readinessGate";
import { LIVE_PERSONA_LIST } from "./lib/liveConversationIntelligence";
import { store, uid } from "./lib/store";
import { brand } from "./lib/brand";
import { isLocked as keysAreLocked } from "./lib/secretsVault";
const UnlockKeys = lazyWithRetry(() => import("./components/UnlockKeys"));
import { useStore } from "./hooks/useStore";
import type { ChatMessage } from "./types";

type PendingImage = { data: string; mediaType: string } | null;
type SettingsRouteContext = { tab?: SettingsTab; anchor?: string };

function localIsoDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Lokalne proaktywne powitanie (bez API) — pora dnia + krótki raport.
function buildGreeting(): string {
  const s = store.settings;
  const d = store.data;
  const now = new Date();
  const h = now.getHours();
  const part = h < 12 ? "Dzień dobry" : h < 18 ? "Dobre popołudnie" : "Dobry wieczór";
  const today = localIsoDate(now);
  const tasks = d.tasks.filter((t) => !t.done).length;
  const events = d.calendar.filter((e) => e.start.slice(0, 10) === today).length;
  const cards = dueCount();
  const bits: string[] = [];
  if (tasks) bits.push(`${tasks} aktywnych zadań`);
  if (events) bits.push(`${events} dziś w kalendarzu`);
  if (cards) bits.push(`${cards} fiszek do powtórki`);
  const parts = [`${part}, ${s.userName}.`];
  if (bits.length) parts.push(`Masz ${bits.join(" i ")}.`);
  parts.push("W czym mogę pomóc?");
  return parts.join(" ");
}

// Poranny raport: pora dnia + pogoda (best-effort) + kalendarz + zadania.
async function buildBriefing(): Promise<string> {
  // Chief of Staff: strukturalny przegląd z istniejących danych (zadania/zaległości/leady/
  // relacje/rekomendacje) — logika w testowanym `chiefOfStaff.ts` (jedyny silnik odprawy).
  const d = store.data;
  let weather = "";
  try {
    const w = await getWeather();
    if (w && !/nie udało|niedostęp/i.test(w)) weather = w;
  } catch {
    /* pomiń pogodę */
  }
  const b = buildChiefBriefing(
    { tasks: d.tasks, reminders: d.reminders, calendar: d.calendar, leads: d.leads, people: d.world?.entities || [] },
    Date.now(),
    weather || undefined,
  );
  return formatBriefing(b);
}

const initialChat = (() => {
  const chats = loadChats();
  return chats[0] ?? null;
})();

export default function App() {
  const { settings } = useStore();
  const [messages, setMessages] = useState<ChatMessage[]>(initialChat?.messages ?? []);
  const [activeId, setActiveId] = useState<string>(initialChat?.id ?? uid());
  // JEDNA nawigacja: wszystkie „zwykłe" ekrany mają jeden aktywny stan (route) + historię „Wstecz".
  // Stare flagi showX/setShowX są WYPROWADZANE z routera (adapter) — kod wywołujący działa bez zmian,
  // a otwarcie ekranu zamyka poprzedni (koniec nakładających się okien). Overlaye systemowe (zgoda,
  // blokada, Live/Boss/HUD/⌘K/powiadomienia) mają własny stan i nie przechodzą przez router.
  const [route, dispatch] = useReducer(uiRouteReducer, initialRoute);
  const screenSetter = (id: string) => (v: boolean) => dispatch(v ? { type: "open", screen: id } : { type: "closeIf", screen: id });
  const routeScreenRef = useRef<string | null>(null);
  routeScreenRef.current = route.screen;

  // Stabilny opener (dispatch jest stały) — do hooków z [] (requestScreen, ⌘K) bez migotania zależności.
  const openScreen = useCallback((id: string) => {
    const prev = routeScreenRef.current;
    if (prev && prev !== id && typeof document !== "undefined") {
      const bodyEl = document.querySelector<HTMLElement>(
        '.sheet:not(.live):not(.hud):not([data-dialog="true"]) .panel-body',
      );
      if (bodyEl) saveScroll(prev, bodyEl.scrollTop);
      if (isDirty(prev)) {
        toast("Szkic zachowany — możesz wrócić w każdej chwili");
      }
    }
    recordVisit(id);
    dispatch({ type: "open", screen: id });
  }, []);
  const openConnectionSettings = useCallback(() => dispatch({ type: "open", screen: "settings", ctx: { tab: "integrations", anchor: "set-salesos" } satisfies SettingsRouteContext }), []);
  const goBack = () => dispatch({ type: "back" });
  const showHistory = route.screen === "history"; const setShowHistory = screenSetter("history");
  // Czat prywatny/tymczasowy (jak w ChatGPT) — rozmowa NIE trafia do historii ani pamięci.
  const [privateChat, setPrivateChat] = useState(false);
  const [showFreeModelsMenu, setShowFreeModelsMenu] = useState(false);
  const showProjects = route.screen === "projects"; const setShowProjects = screenSetter("projects");
  const showJournal = route.screen === "journal"; const setShowJournal = screenSetter("journal");
  const showSales = route.screen === "sales"; const setShowSales = screenSetter("sales");
  const showMoney = route.screen === "money"; const setShowMoney = screenSetter("money");
  const showHelp = route.screen === "help"; const setShowHelp = screenSetter("help");
  const showMore = route.screen === "more"; const setShowMore = screenSetter("more");
  const showGadgets = route.screen === "gadgets"; const setShowGadgets = screenSetter("gadgets");
  const [showHud, setShowHud] = useState(false);
  const showStudio = route.screen === "studio"; const setShowStudio = screenSetter("studio");
  const showWeb = route.screen === "web"; const setShowWeb = screenSetter("web");
  // Most Lead → demo: gdy „Zbuduj demo" ruszy z konkretnego leada, jego kontekst zasila kreator.
  const [webContext, setWebContext] = useState<GrowthContext | null>(null);
  const [interim, setInterim] = useState("");
  const [orb, setOrb] = useState<OrbState>("idle");
  const [busy, setBusy] = useState(false);
  const showSettings = route.screen === "settings"; const setShowSettings = screenSetter("settings");
  const settingsRoute = showSettings ? route.ctx as SettingsRouteContext | undefined : undefined;
  const closeSettings = () => canGoBack(route) ? goBack() : setShowSettings(false);
  const showPanels = route.screen === "panels"; const setShowPanels = screenSetter("panels");
  const [showLive, setShowLive] = useState(false);
  const liveSession = useConversationSessionState();
  const [micOn, setMicOn] = useState(false);
  const [liveId, setLiveId] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<PendingImage>(null);
  const [externalDraft, setExternalDraft] = useState<{ id: number; text: string } | null>(null);
  const [pendingConsent, setPendingConsent] = useState<PendingConsent | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [councilStep, setCouncilStep] = useState<string | null>(null);
  const [bgMissions, setBgMissions] = useState<QueuedMission[]>(() => missionQueue.list());
  useEffect(() => missionQueue.subscribe(setBgMissions), []);
  const showGuardian = route.screen === "guardian"; const setShowGuardian = screenSetter("guardian");
  const showMind = route.screen === "mind"; const setShowMind = screenSetter("mind");
  const showGoal = route.screen === "goal"; const setShowGoal = screenSetter("goal");
  const showGrowthDay = route.screen === "growthDay"; const setShowGrowthDay = screenSetter("growthDay");
  const showCandidates = route.screen === "candidates"; const setShowCandidates = screenSetter("candidates");
  const showGoalStatus = route.screen === "goalStatus"; const setShowGoalStatus = screenSetter("goalStatus");
  const showForge = route.screen === "forge"; const setShowForge = screenSetter("forge");
  const showAether = route.screen === "aether"; const setShowAether = screenSetter("aether");
  const showAntigravity = route.screen === "antigravity"; const setShowAntigravity = screenSetter("antigravity");
  const showDualCortex = route.screen === "dual-cortex"; const setShowDualCortex = screenSetter("dual-cortex");
  const showUpdate = route.screen === "update"; const setShowUpdate = screenSetter("update");
  const showFlow = route.screen === "flow"; const setShowFlow = screenSetter("flow");
  const showSoul = route.screen === "soul"; const setShowSoul = screenSetter("soul");
  const showGalaxy = route.screen === "galaxy"; const setShowGalaxy = screenSetter("galaxy");
  const showIntegrations = route.screen === "integrations"; const setShowIntegrations = screenSetter("integrations");
  const showImpuls = route.screen === "impuls"; const setShowImpuls = screenSetter("impuls");
  const showAgentWorkspace = route.screen === "agentWorkspace"; const setShowAgentWorkspace = screenSetter("agentWorkspace");
  const showSkillsManager = route.screen === "skillsManager"; const setShowSkillsManager = screenSetter("skillsManager");
  const showBrowserOperator = route.screen === "browserOperator"; const setShowBrowserOperator = screenSetter("browserOperator");
  const showElectronicLab = route.screen === "electronicLab"; const setShowElectronicLab = screenSetter("electronicLab");
  const showIotHub = route.screen === "iotHub"; const setShowIotHub = screenSetter("iotHub");
  const showWorldBrain = route.screen === "worldBrain"; const setShowWorldBrain = screenSetter("worldBrain");
  const showMissionControl = route.screen === "missionControl"; const setShowMissionControl = screenSetter("missionControl");
  const showPortableProfile = route.screen === "portableProfile"; const setShowPortableProfile = screenSetter("portableProfile");
  const showShowcase = route.screen === "showcase"; const setShowShowcase = screenSetter("showcase");
  const [showcaseAutoStart, setShowcaseAutoStart] = useState(false);
  const [mailPreset, setMailPreset] = useState<{ to: string; subject: string; body: string } | null>(null);
  const [avatarMode, setAvatarMode] = useState<"living" | "orb" | "hologram">(() => {
    try {
      const saved = localStorage.getItem("jarvis.avatar.mode");
      if (saved === "hologram" || saved === "orb" || saved === "living") return saved;
      return "living";
    } catch {
      return "living";
    }
  });
  const selectAvatarMode = useCallback((mode: "living" | "orb" | "hologram") => {
    setAvatarMode(mode);
    try { localStorage.setItem("jarvis.avatar.mode", mode); } catch { /* ignore */ }
  }, []);
  const layout = useAdaptiveLayout();
  const railCollapsed = layout.leftMode === "icons";
  const [helpModuleId, setHelpModuleId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHelpEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ moduleId?: string }>).detail;
      setHelpModuleId(detail?.moduleId || route.screen || "chat");
    };
    window.addEventListener("jarvis:open-module-help", onHelpEvt);
    return () => window.removeEventListener("jarvis:open-module-help", onHelpEvt);
  }, [route.screen]);
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const syncShellClasses = () => {
      const desktopShell = window.innerWidth >= 1120;
      document.body.classList.toggle("ows-shell", desktopShell);
      document.body.classList.toggle("ows-rail-collapsed", desktopShell && railCollapsed);
      document.body.classList.toggle("ows-has-screen", desktopShell && Boolean(route.screen));
    };
    syncShellClasses();
    const onResize = () => {
      syncShellClasses();
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, [railCollapsed, route.screen]);

  useEffect(() => {
    if (!route.screen || typeof document === "undefined") return;
    const savedTop = readScroll(route.screen);
    if (!savedTop) return;
    let tries = 0;
    let rafId = 0;
    const apply = () => {
      tries++;
      const el = document.querySelector<HTMLElement>(
        '.sheet:not(.live):not(.hud):not([data-dialog="true"]) .panel-body',
      );
      if (el) {
        el.scrollTop = savedTop;
        if (el.scrollTop > 0 || tries >= 6) return;
      }
      if (tries < 6 && typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(apply);
      }
    };
    rafId = typeof requestAnimationFrame === "function" ? requestAnimationFrame(apply) : 0;
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    };
  }, [route.screen]);
  const splitOpen = layout.split.enabled;
  const setSplitOpen = useCallback((nextOrUpdater: boolean | ((prev: boolean) => boolean)) => {
    const cur = layout.split.enabled;
    const next = typeof nextOrUpdater === "function" ? nextOrUpdater(cur) : nextOrUpdater;
    setSplitEnabled(next);
  }, [layout.split.enabled]);
  const [splitTab, setSplitTab] = useState<SplitTab>("tasks");
  const [simpleUiMode, setSimpleUiMode] = useState(() => {
    try { return localStorage.getItem("jarvis.ui.expert") !== "1"; } catch { return true; }
  });
  const [autopilotBadge, setAutopilotBadge] = useState(() => computeAutopilotBadge());
  const [brainTelemetry, setBrainTelemetry] = useState(() => getBrainTelemetrySnapshot());
  useEffect(() => {
    const syncBadge = () => setAutopilotBadge(computeAutopilotBadge());
    const offSub = subscribeAutopilotBadge(setAutopilotBadge);
    const offTelemetry = subscribeBrainTelemetry(setBrainTelemetry);
    if (typeof window !== "undefined") {
      window.addEventListener("online", syncBadge);
      window.addEventListener("offline", syncBadge);
    }
    return () => {
      offSub();
      offTelemetry();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", syncBadge);
        window.removeEventListener("offline", syncBadge);
      }
    };
  }, []);
  const toggleRailCollapsed = useCallback(() => {
    setLeftMenuMode(layout.leftMode === "icons" ? "expanded" : "icons");
  }, [layout.leftMode]);
  const toggleSimpleUiMode = useCallback(() => {
    setSimpleUiMode((prev) => {
      const next = !prev;
      try { localStorage.setItem("jarvis.ui.expert", next ? "0" : "1"); } catch { /* ignore */ }
      toast(next ? "Tryb Prosty: czysty, spokojny interfejs" : "Tryb Ekspert: wszystkie przełączniki AI widoczne naraz");
      return next;
    });
  }, []);
  const toggleSplit = useCallback((targetTab?: SplitTab) => {
    const isWide = typeof window !== "undefined" && window.innerWidth >= 1120;
    if (!isWide) {
      if (targetTab === "integrations") { openScreen("integrations"); return; }
      if (targetTab === "tasks") { openScreen("tasks"); return; }
      if (targetTab === "projects") { openScreen("projects"); return; }
      if (targetTab === "pulse") { openScreen("growthDay"); return; }
      if (targetTab === "gpu") {
        dispatch({ type: "open", screen: "settings", ctx: { tab: "voice", anchor: "set-colab" } satisfies SettingsRouteContext });
        return;
      }
      openScreen("galaxy");
      return;
    }
    if (!targetTab) {
      setSplitEnabled(!splitOpen);
      return;
    }
    const firstMod = layout.split.panes[0]?.module;
    if (splitOpen && firstMod === targetTab) {
      setSplitEnabled(false);
      return;
    }
    setSplitTab(targetTab);
    setSplitEnabled(true, targetTab);
  }, [openScreen, splitOpen, layout.split.panes]);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [showCmd, setShowCmd] = useState(false);
  const [showWindowManager, setShowWindowManager] = useState(false);
  const openWindows = useOpenWindowsList();
  const openWindowModules = useMemo(
    () => openWindows.filter((w) => w.mode !== "main").map((w) => w.moduleId),
    [openWindows],
  );
  const showRecall = route.screen === "recall"; const setShowRecall = screenSetter("recall");
  const [recallSeed, setRecallSeed] = useState("");
  const [showBoss, setShowBoss] = useState(false);
  const [completionHidden, setCompletionHidden] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [decision, setDecision] = useState<DecisionCandidate | null>(null); // 🧠 auto-capture
  const [voiceIssue, setVoiceIssue] = useState<VoiceUnavailableInfo | null>(null); // 🎙 wybrany głos padł — pytamy
  const tipCountRef = useRef(0);
  // ⌘K — referencja na świeże akcje (rejestr poleceń budowany NIŻEJ, po deklaracji wszystkich stanów,
  // by uniknąć TDZ na setterach useState).
  const actionsRef = useRef<Record<string, () => void>>({});
  // 🎙 Wybrany głos chwilowo padł — pokaż kartę (Ponów / Systemowy raz), NIE zmieniaj głosu po cichu.
  useEffect(() => {
    setVoiceUnavailableHandler((info) => setVoiceIssue(info));
    return () => setVoiceUnavailableHandler(null);
  }, []);
  // Skróty globalne: Ctrl+K, Ctrl+B, Ctrl+Shift+B, Ctrl+\, Ctrl+Shift+I, Ctrl+J, Alt+Z, Alt+1..6, F1.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setShowCmd((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName || "";
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target as HTMLElement | null)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        setLeftMenuMode(layout.leftMode === "hidden" ? "expanded" : "hidden");
        return;
      }
      if (!typing && (e.metaKey || e.ctrlKey) && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        toggleRailCollapsed();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setSplitOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        setZenMode((prev) => {
          const next = !prev;
          try { localStorage.setItem("jarvis.ui.zen", next ? "1" : "0"); } catch { /* ignore */ }
          toast(next ? "✨ Tryb Sovereign Zen (Ctrl+Shift+Z aby wyjść)" : "Przywrócono pełny widok");
          return next;
        });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "i" || e.key === "I")) {
        e.preventDefault();
        setRightPanelOpen(!layout.rightOpen);
        return;
      }
      if (!typing && (e.metaKey || e.ctrlKey) && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        setBottomPanelOpen(!layout.bottomOpen);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === "z" || e.key === "Z") {
          e.preventDefault();
          const res = toggleFocusPreset();
          toast(`Układ: ${LAYOUT_PRESETS.find((p) => p.id === res.preset)?.shortLabel || "Custom"}`);
          return;
        }
        const presetMap: Record<string, LayoutPresetId> = {
          "1": "focus",
          "2": "standard",
          "3": "operator",
          "4": "mission",
          "5": "research",
          "6": "developer",
        };
        if (presetMap[e.key]) {
          e.preventDefault();
          applyLayoutPreset(presetMap[e.key]);
          toast(`Układ: ${LAYOUT_PRESETS.find((p) => p.id === presetMap[e.key])?.shortLabel || presetMap[e.key]}`);
          return;
        }
      }
      if (e.key === "F1" || (!typing && e.shiftKey && e.key === "?")) {
        e.preventDefault();
        setHelpModuleId(route.screen || "chat");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleRailCollapsed, setSplitOpen, layout.leftMode, layout.rightOpen, layout.bottomOpen, route.screen]);
  // 🩺 Watchdog Szefa (self-heal + alerty) — logika w useWatchdog (wydzielona z App.tsx).
  useWatchdog(() => setShowGuardian(true));
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [locked, setLocked] = useState(lockIsSet());
  const [onboarding, setOnboarding] = useState(needsOnboarding());
  const [keysLocked, setKeysLocked] = useState(keysAreLocked());
  const [clipSuggest, setClipSuggest] = useState<string>("");
  const [zenMode, setZenMode] = useState<boolean>(() => {
    try { return localStorage.getItem("jarvis.ui.zen") === "1"; } catch { return false; }
  });
  const toggleZenMode = useCallback(() => {
    setZenMode((prev) => {
      const next = !prev;
      try { localStorage.setItem("jarvis.ui.zen", next ? "1" : "0"); } catch { /* ignore */ }
      toast(next ? "✨ Tryb Sovereign Zen (Ctrl+Shift+Z aby wyjść)" : "Przywrócono pełny widok");
      return next;
    });
  }, []);
  const [showVoice, setShowVoice] = useState(false);
  const showVoiceRef = useRef(false);
  showVoiceRef.current = showVoice;
  const [showUbuntuQr, setShowUbuntuQr] = useState(false);
  const [showModelWarehouse, setShowModelWarehouse] = useState(false);
  const showAdmin = route.screen === "admin"; const setShowAdmin = screenSetter("admin");
  const showCards = route.screen === "cards"; const setShowCards = screenSetter("cards");
  const showTranscribe = route.screen === "transcribe"; const setShowTranscribe = screenSetter("transcribe");
  const showProfile = route.screen === "profile"; const setShowProfile = screenSetter("profile");
  const showTasks = route.screen === "tasks"; const setShowTasks = screenSetter("tasks");
  const showTranslator = route.screen === "translator"; const setShowTranslator = screenSetter("translator");
  const showBargain = route.screen === "bargain"; const setShowBargain = screenSetter("bargain");
  const showWhereToBuy = route.screen === "whereToBuy"; const setShowWhereToBuy = screenSetter("whereToBuy");
  const showShoppingList = route.screen === "shoppingList"; const setShowShoppingList = screenSetter("shoppingList");
  const [showNotifs, setShowNotifs] = useState(false);
  const [popoverGpuTab, setPopoverGpuTab] = useState<"colab" | "modal">(() => {
    const colabSt = getColabStatus().state;
    return colabSt === "online" || colabSt === "checking" ? "colab" : "modal";
  });
  const showStatus = route.screen === "status"; const setShowStatus = screenSetter("status");
  const showCloudControl = route.screen === "cloud-control"; const setShowCloudControl = screenSetter("cloud-control");
  const showCommandCenter = route.screen === "command-center"; const setShowCommandCenter = screenSetter("command-center");
  const showCosts = route.screen === "costs"; const setShowCosts = screenSetter("costs");
  const showMemory = route.screen === "memory"; const setShowMemory = screenSetter("memory");
  const showAudit = route.screen === "audit"; const setShowAudit = screenSetter("audit");
  const showSent = route.screen === "sent"; const setShowSent = screenSetter("sent");
  const showContent = route.screen === "content"; const setShowContent = screenSetter("content");
  const showBrand = route.screen === "brand"; const setShowBrand = screenSetter("brand");
  const showMail = route.screen === "mail"; const setShowMail = screenSetter("mail");
  const showFinance = route.screen === "finance"; const setShowFinance = screenSetter("finance");
  const showAds = route.screen === "ads"; const setShowAds = screenSetter("ads");

  useEffect(() => {
    setContextSnapshotMeta({ activeView: route.screen || "chat" });
    if (route.screen) {
      recordRecentUiAction(screenLabel(route.screen), "screen", route.screen);
      if (layout.prefs.autoContextRightPanel && layout.rightOpen && !layout.rightPinned) {
        if (route.screen === "forge" || route.screen === "browserOperator" || route.screen === "hud") {
          setRightPanelTab("desktop");
        } else if (route.screen === "guardian" || route.screen === "command-center") {
          setRightPanelTab("diagnostics");
        } else if (route.screen === "goalStatus" || route.screen === "agentWorkspace") {
          setRightPanelTab("plan");
        } else if (route.screen === "tasks" || route.screen === "projects") {
          setRightPanelTab("tasks");
        }
      }
    }
  }, [route.screen, layout.prefs.autoContextRightPanel, layout.rightOpen, layout.rightPinned]);

  // 🎯 Jeden Jarvis: czat/głos otwiera dowolny moduł (narzędzie open_screen → navIntent). Subskrypcja
  // raz przy montażu (settery useState są stabilne). Nieinwazyjne — nie rusza dotychczasowych ścieżek.
  useEffect(() => {
    // Overlaye systemowe mają własny stan (nie router). Reszta ekranów idzie przez openScreen (router).
    const OVERLAY: Record<string, (v: boolean) => void> = { boss: setShowBoss, hud: setShowHud };
    const ROUTE_ALIAS: Record<string, string> = { data: "panels" }; // navIntent „data" → ekran „panels"
    // Otwarcie przez router SAMO zamyka poprzedni ekran i odkłada go na stos „Wstecz" (np. Centrum→ekran).
    return onScreenRequest((id) => {
      if (OVERLAY[id]) { OVERLAY[id](true); return; }
      openScreen(ROUTE_ALIAS[id] ?? id);
    });
  }, [openScreen]);
  // ⌘K — rejestr poleceń. MUSI być po WSZYSTKICH useState (referuje settery), inaczej TDZ na pierwszym
  // renderze (fabryka useMemo wykonuje się od razu). Stabilny (deps []); akcje przez actionsRef.
  const commands = useMemo<CommandItem[]>(() => {
    // „Otwórz" idzie przez router (openScreen) — stabilne, bez migotania zależności; overlay (HUD) osobno.
    const open = (id: string, title: string, icon: string, keywords = ""): CommandItem =>
      ({ id, title, icon, keywords, group: "Otwórz", run: () => openScreen(id) });
    const act = (id: string, title: string, icon: string, keywords = ""): CommandItem =>
      ({ id, title, icon, keywords, group: "Akcja", run: () => actionsRef.current[id]?.() });
    return [
      open("galaxy", "Galaktyka 3D — Mapa Wiedzy", "🌌", "galaktyka 3d mapa wiedzy graf neural spatial swiat"),
      open("integrations", "Centrum Połączeń i Integracji", "🔌", "integracje polaczenia ollama chmura browser bridge mcp poczta kalendarz"),
      open("settings", "Ustawienia", "⚙", "klucze model glos motyw konto api"),
      open("sales", "Pulpit Sprzedaży", "📈", "leady crm oferty klienci sprzedaz"),
      open("finance", "Finanse", "💰", "finanse projekty zysk marza cash flow kpi przychod faktury"),
      open("impuls", "ImPULS Akademia — Centrum A–Z", "🏛", "impuls akademia finanse strona katalog crm platnosci adbot utm qr oracle"),
      open("mail", "Wyślij e-mail", "✉", "mail email wyslij poczta oferta wiadomosc"),
      open("sent", "Wysłane", "📤", "wyslane maile skrzynka historia poczty"),
      open("brand", "Dusza Marki", "🎨", "marka brand ton kolory fonty styl spojnosc"),
      open("goal", "Zleć cel", "🎯", "do-for-me projekt plan wieloetapowe cel"),
      open("growthDay", "Plan dnia", "📅", "plan dnia rekomendacje roi wzrost co dzis zrobic orchestrator"),
      open("candidates", "Kandydaci leadów", "🧲", "kandydaci leady szukaj firmy osm import bez zapisu crm"),
      open("goalStatus", "Cele (autonomia)", "🎯", "cele postep autonomia zatrzymaj wznow anuluj trwaly cel status"),
      open("missionControl", "Mission Control — Self-Dev & Watchdog", "🛡", "mission control selfdev watchdog worktree rollback"),
      open("portableProfile", "Portable Profile Center (USB & Cloud)", "💾", "portable profile usb pendrive asymilacja hosta jvault backup google drive"),
      open("showcase", "Live Showcase — 4-Aktowy Pokaz i QR R4", "✨", "showcase pokaz na zywo qr challenge reality chain stl"),
      open("aether", "JARVIS AETHER Omniverse — Żywa Przestrzeń 3D", "🌌", "aether omniverse synth core human silnik dc mosfet holo companion"),
      open("forge", "Jarvis Forge — autonomiczne programowanie", "⚒", "forge kod programowanie agent repo testy debug naprawa git"),
      {
        id: "open-forge-window",
        title: "Jarvis Forge — Osobne okno Desktop Workbench",
        icon: "🖥",
        group: "Otwórz",
        keywords: "forge okno desktop workbench ide standalone matrix osobne",
        run: () => {
          void import("./lib/desktop").then(({ openForgeWindowOnPc }) =>
            openForgeWindowOnPc().then((r) => {
              if (!r.ok) openScreen("forge");
            }),
          ).catch(() => openScreen("forge"));
        },
      },
      open("antigravity", "Antigravity K53 — agent + sterowanie laptopem", "🤖", "antigravity agy k53 asus qemu sterowanie laptopem mcp"),
      open("dual-cortex", "Dual-Cortex — Sterowanie Ubuntu + Telefonem", "📡", "dual cortex ubuntu android wayland at-spi2 pipewire sluchawki bluetooth whatsapp handoff"),
      open("flow", "JARVIS Flow — Reżyser Skupienia", "⚡", "flow skupienie pomodoro focus parking mysli dzwiek szum alpha"),
      open("soul", "Anioł Stróż & Kompas Życia", "🪽", "aniol stroz kompas zycia wartosci przymierze skarbiec zwyciestw kapsula czasu oddech motywacja"),
      open("update", "Aktualizuj JARVIS (Ubuntu / Windows / Android)", "⬇", "aktualizuj aktualizacja pobierz appimage deb exe apk ota nowa wersja"),
      open("studio", "Studio Obrazów", "🎨", "zdjecia edycja generuj obraz foto"),
      open("guardian", "Diagnoza i naprawa", "🩺", "napraw przyspiesz pomoc diagnoza strażnik"),
      open("mind", "Umysł JARVISA", "🧠", "odprawa pamiec swiat wzorce samoocena"),
      open("memory", "Co JARVIS o mnie wie", "🧠", "pamiec fakty edytuj usun wiedza"),
      open("worldBrain", "World Brain — Graf, Blizny i Knowledge Vault", "🧬", "world brain graf bitemporalny blizny knowledge vault fts5 rrf"),
      open("profile", "Mój profil", "👤", "kim jestem profil"),
      open("tasks", "Zadania", "✅", "gtd projekty priorytety todo"),
      open("journal", "Dziennik", "📔", "przemyslenia notatki"),
      open("web", "Kreator stron", "🌐", "strona witryna www"),
      open("money", "Zarabianie", "💰", "dochod autopilot pieniadze"),
      open("bargain", "Łowca Okazji", "🏷", "tanio kup okazja cena"),
      open("whereToBuy", "Gdzie kupić", "🛒", "gdzie kupic sklep cena porownanie"),
      open("shoppingList", "Lista zakupów", "📝", "lista zakupow zakupy kup"),
      open("translator", "Tłumacz na żywo", "🌍", "tlumacz jezyk rozmowa"),
      open("transcribe", "Transkrypcja", "🎙", "spotkanie mowa tekst"),
      open("cards", "Kapsuły Wiedzy", "🃏", "ucz fiszki nauka"),
      open("content", "Maszynka do kontentu", "📱", "posty social media"),
      open("ads", "Generator reklam", "📢", "reklamy google facebook ads"),
      { id: "hud", title: "Wizja (kamera)", icon: "👁", keywords: "kamera widzisz obraz wizja", group: "Otwórz", run: () => setShowHud(true) },
      open("status", "Stan systemu", "🩺", "diagnostyka co dziala"),
      open("cloud-control", "ARTUR CLOUD CONTROL", "◈", "jarvis uslugi colab tailscale gpu vram cu laptop sterowanie panel"),
      open("command-center", "JARVIS COMMAND CENTER 3.0", "🧭", "command center supervisor autonomia silniki engine manager colab compute units update rollback"),
      open("recall", "Recall — znajdź wszystko", "🔎", "szukaj znajdz historia czat dziennik pamiec notatki recall"),
      { id: "data", title: "Dane i kopia", icon: "🗄", keywords: "backup eksport dane kopia", group: "Otwórz", run: () => openScreen("panels") },
      act("boss", "Tryb Szefa — agent głosowy (Matrix)", "⬢", "szef boss matrix agent glos rozkaz wykonaj strażnik"),
      act("voicemode", "Tryb Słuchawki (rozmowa)", "🎧", "glos hands-free rozmowa"),
      act("live", "Rozmowa na żywo", "☎", "live glos telefon"),
      act("newchat", "Nowa rozmowa", "＋", "wyczysc reset czat"),
      act("private", "Czat prywatny (przełącz)", "🕶", "prywatny incognito"),
      act("exportmd", "Eksportuj rozmowę (Markdown)", "📤", "eksport zapisz markdown kopiuj rozmowa udostepnij"),
      act("mic", "Mikrofon (przełącz)", "🎤", "sluchaj mow mikrofon"),
      act("forge-probe-free", "Probe Free API — Test darmowych kluczy 0.00 PLN", "⚡", "probe free api klucze sejf 0 pln darmowe modele quota"),
      act("forge-shadow-review", "Jarvis Forge — Przegląd kwarantanny Shadow Mode (5/5)", "🛡", "shadow mode kwarantanna 5/5 capability gaps luki forge"),
      act("tactical-density-toggle", "Przełącz gęstość: Compact Tactical / Expanded Studio", "◫", "gestosc compact tactical expanded studio layout"),
      act("tactical-zen-toggle", "Przełącz tryb Zen Stage", "⊡", "zen stage skupienie widok"),
      act("layout-focus", "Układ przestrzeni: Focus (Alt+1)", "🎯", "uklad focus czysty pelny ekran"),
      act("layout-standard", "Układ przestrzeni: Standard (Alt+2)", "◫", "uklad standard domyslny"),
      act("layout-operator", "Układ przestrzeni: Operator (Alt+3)", "🖥", "uklad operator desktop narzedzia"),
      act("layout-mission", "Układ przestrzeni: Mission Control (Alt+4)", "📊", "uklad mission control zadania plan"),
      act("layout-research", "Układ przestrzeni: Research 3 panele (Alt+5)", "🔎", "uklad research przegladarka 3 panele"),
      act("layout-developer", "Układ przestrzeni: Developer (Alt+6)", "⌨", "uklad developer logi diagnostyka terminal"),
      act("toggle-right-inspector", "Pokaż / ukryj Prawy Panel Kontekstowy (Ctrl+Shift+I)", "◨", "prawy panel inspektor plan zadania logi"),
      act("toggle-bottom-panel", "Pokaż / ukryj Dolny Panel Roboczy (Ctrl+J)", "⬓", "dolny panel aktywnosc logi telemetria"),
      act("open-personalization", "Personalizacja Przestrzeni Roboczej", "🧭", "personalizacja szerokosc profil uklad menu"),
      act("open-help", "Jak używać? — Pomoc kontekstowa (F1)", "❓", "pomoc jak uzywac instrukcja skroty"),
      // ⚡ Szybkie startery (biblioteka promptów) — od razu ruszają z robotą.
      ...PRESETS.map((p): CommandItem => ({ id: p.id, title: p.title, icon: p.icon, keywords: p.kw, group: "⚡ Startery", run: () => actionsRef.current[p.id]?.() })),
      // Dodatkowe ekrany z Unified Capability Gateway (bez duplikowania istniejących ID).
      ...(() => {
        const covered = new Set([
          "galaxy", "integrations", "settings", "sales", "finance", "impuls", "mail", "sent", "brand",
          "goal", "growthDay", "candidates", "goalStatus", "forge", "antigravity", "dual-cortex",
          "flow", "soul", "update", "studio", "guardian", "mind", "memory", "profile", "tasks",
          "journal", "web", "money", "bargain", "whereToBuy", "shoppingList", "translator", "transcribe",
          "cards", "content", "ads", "hud", "status", "cloud-control", "command-center", "recall", "data",
          "wheretobuy", "shoppinglist", "helpfaq", "worldBrain", "missionControl", "portableProfile", "showcase", "aether",
        ]);
        const extra: CommandItem[] = [];
        for (const a of listActions()) {
          if (a.id.indexOf("nav.open:") !== 0) continue;
          const scr = a.id.slice("nav.open:".length);
          if (covered.has(scr)) continue;
          covered.add(scr);
          extra.push({
            id: scr,
            title: a.label.replace(/^Otwórz:\s*/, ""),
            icon: "◫",
            keywords: a.keywords.join(" "),
            group: "Otwórz",
            run: () => openScreen(scr),
          });
        }
        return extra;
      })(),
    ];
  }, [openScreen]);
  // 💡 Dymki-porady (coaching): nienachalnie, po chwili i co kilka minut, gdy nie pracujesz; maks 4/sesję.
  useEffect(() => {
    if (store.settings.tips === false) return;
    const maybeShow = () => {
      if (tipCountRef.current >= 4 || busyRef.current || !hasUsableBrain()) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      setTip((cur) => {
        if (cur) return cur; // już wisi jeden
        const ctx = { hasBrain: true, messages: messagesRef.current.length, desktop: isDesktop() };
        // Pierwsza porada sesji: dzienny digest „Dziś możesz: …" (raz dziennie); potem pojedyncze.
        const t = (tipCountRef.current === 0 ? dailyDigestNow(ctx) : null) ?? nextTip(ctx);
        if (t) { if (t.id === "digest") recordDigestShown(); else recordTipShown(t.id); tipCountRef.current += 1; }
        return t;
      });
    };
    const first = setTimeout(maybeShow, 35_000);
    const iv = setInterval(maybeShow, 4 * 60_000);
    return () => { clearTimeout(first); clearInterval(iv); };

  }, []);
  const onTipAction = (actionId: string) => { setTip(null); commands.find((c) => c.id === actionId)?.run(); };
  const showFaq = route.screen === "faq"; const setShowFaq = screenSetter("faq");
  const [booting, setBooting] = useState(true); // ładne „włączanie" przy starcie
  const [liveUpgradeNotice, setLiveUpgradeNotice] = useState<{ sha: string; title: string } | null>(null);
  const initialSyncedShaRef = useRef<string | null>(null);
  const lastActivityAtRef = useRef<number>(Date.now());
  useEffect(() => {
    if (!isDesktop()) return;
    const touch = () => { lastActivityAtRef.current = Date.now(); };
    window.addEventListener("pointerdown", touch, { passive: true });
    window.addEventListener("keydown", touch, { passive: true });
    let cancelled = false;
    const pollSync = async () => {
      try {
        const { fetchNonstopQueueStatus } = await import("./lib/forgeClient");
        const st = await fetchNonstopQueueStatus();
        if (cancelled || !st?.ok || !st.liveJarvisSync) return;
        const sha = st.liveJarvisSync.lastSyncedCommitSha;
        if (!sha) return;
        if (initialSyncedShaRef.current === null) {
          initialSyncedShaRef.current = sha;
          return;
        }
        if (st.liveJarvisSync.status === "synced" && sha !== initialSyncedShaRef.current) {
          const alreadyReloaded = (() => {
            try { return sessionStorage.getItem("jarvis.liveSyncReloadedSha") === sha; } catch { return false; }
          })();
          if (alreadyReloaded) return;
          setLiveUpgradeNotice({ sha, title: st.liveJarvisSync.lastSyncedTitle || "Ulepszenie JARVIS Forge" });
          const idleMs = Date.now() - lastActivityAtRef.current;
          if (!busy && !showLive && !showForge && !micOn && !pendingConsent && idleMs >= 20_000) {
            try { sessionStorage.setItem("jarvis.liveSyncReloadedSha", sha); } catch { /* ignore */ }
            window.location.reload();
          }
        }
      } catch {
        // Cicha odporność gdy demon Forge jest chwilowo wyłączony
      }
    };
    const startTimer = setTimeout(() => { void pollSync(); }, 8000);
    const interval = setInterval(() => { void pollSync(); }, 25_000);
    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      clearInterval(interval);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
    };
  }, [busy, showLive, showForge, micOn, pendingConsent]);
  // null = sprawdzam aktywację; true/false = wynik. Brama licencji przed całą apką.
  const [licensed, setLicensed] = useState<boolean | null>(licenseRequired() ? null : true);
  const [licInfo, setLicInfo] = useState<LicenseInfo | null>(null); // do statusu trialu/wygaśnięcia
  const [licNudgeOff, setLicNudgeOff] = useState(false); // schowano baner na tę sesję
  const [showRelicense, setShowRelicense] = useState(false); // wpisanie nowego klucza (przedłużenie)

  useEffect(() => {
    if (licenseRequired()) checkActivation().then((r) => { setLicensed(r.valid); setLicInfo(r); });
  }, []);

  const listenerRef = useRef<VoiceListener | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const pendingImageRef = useRef<PendingImage>(null);
  pendingImageRef.current = pendingImage;
  const sendRef = useRef<(t: string) => void>(() => {});
  const retryTextRef = useRef<string>(""); // ostatnie polecenie — do przycisku „Ponów"
  // Zapas z poprzedniej odpowiedzi — toast o failoverze pokazujemy przy ZMIANIE stanu (wejście
  // w failover / zmiana zapasu), nie przy każdej wiadomości; sama wiadomość i tak niesie via/fellBack.
  const lastFallbackViaRef = useRef<ProviderId | null>(null);
  const busyRef = useRef(false); // aktualny „busy" dla pętli proaktywnej (bez stale-closure)
  busyRef.current = busy;
  const micSupported = isSpeechSupported();

  const [colabStatus, setColabStatus] = useState<ColabRuntimeStatus>(() => getColabStatus());
  const [colabAutoState, setColabAutoState] = useState<ColabAutoState>(() => getColabAutoState());
  const [modalStatus, setModalStatus] = useState<ModalRuntimeStatus>(() => getModalStatus());
  const [readinessSnap, setReadinessSnap] = useState<ReadinessSnapshot>(() => computeReadinessSnapshot());
  const readinessRef = useRef<ReadinessSnapshot>(readinessSnap);
  readinessRef.current = readinessSnap;
  const [colabUsage, setColabUsage] = useState<ColabUsageSummary>(() => getColabUsageSummary(store.settings.modalUrl));
  const [liveModels, setLiveModels] = useState<LiveModelsSnapshot>(() => getLiveModelStatuses());
  const [liveRefreshBusy, setLiveRefreshBusy] = useState(false);
  const [colabUncensoredOnly, setColabUncensoredOnly] = useState(false);
  const [editingBalance, setEditingBalance] = useState(false);
  const [balanceDraft, setBalanceDraft] = useState("");
  const [colabBusy, setColabBusy] = useState(false);
  const [clipColabCode, setClipColabCode] = useState<string>("");
  const [showBrainPopover, setShowBrainPopover] = useState(false);
  const [colabCatalog, setColabCatalog] = useState<ColabCatalogItem[]>([]);
  const [modelSwitchBusy, setModelSwitchBusy] = useState("");
  const [popoverKeyInput, setPopoverKeyInput] = useState("");
  const [popoverKeyBusy, setPopoverKeyBusy] = useState(false);

  const handlePopoverQuickConnect = useCallback(async (overrideRaw?: string) => {
    const raw = (overrideRaw ?? popoverKeyInput).trim();
    if (!raw || popoverKeyBusy) return;
    setPopoverKeyBusy(true);
    try {
      const res = await connectAnything(raw);
      toast(res.ok ? `✅ ${res.message}` : `⚠ ${res.message}`);
      if (res.ok) {
        setPopoverKeyInput("");
        void verifyActiveBrainLive({ force: true });
        void probeAllConfiguredModelsLive(2800);
        if (res.kind === "colab") void fetchColabModelCatalog(4500).then(setColabCatalog);
      }
    } finally {
      setPopoverKeyBusy(false);
    }
  }, [popoverKeyInput, popoverKeyBusy]);

  const handleAutonomousColabConnect = useCallback(async (pairingUrl: string, sourceLabel = "1 klik") => {
    setColabBusy(true);
    setClipColabCode("");
    toast("🚀 Łączę z serwerem Google Colab GPU…");
    try {
      const res = await connectColabFromInput(pairingUrl);
      if (res.ok) {
        toast(`✅ ${res.message} (${sourceLabel})`);
        void verifyActiveBrainLive({ force: true });
        void probeAllConfiguredModelsLive(2800);
      } else {
        toast(`⚠ ${res.message}`);
      }
    } finally {
      setColabBusy(false);
    }
  }, []);

  const handleConnectColabFromClipboard = useCallback(async () => {
    if (colabBusy) return;
    setColabBusy(true);
    try {
      const res = await connectColabFromClipboard();
      if (res.ok) {
        setClipColabCode("");
        setShowBrainPopover(false);
        toast(`✅ ${res.message}`);
        void verifyActiveBrainLive({ force: true });
        void probeAllConfiguredModelsLive(2800);
      } else {
        toast(`⚠ ${res.message}`);
      }
    } finally {
      setColabBusy(false);
    }
  }, [colabBusy]);

  useEffect(() => {
    const offReadiness = subscribeReadiness(setReadinessSnap);
    const offColab = subscribeColabStatus((st) => {
      setColabStatus(st);
      setColabUsage(getColabUsageSummary(st.endpoint || store.settings.modalUrl));
      setAutopilotBadge(computeAutopilotBadge({ colab: st }));
    });
    const offColabAuto = subscribeColabAutoState(setColabAutoState);
    const offModal = subscribeModalStatus(setModalStatus);
    const offTel = subscribeColabTelemetry(() => {
      setColabUsage(getColabUsageSummary(getColabStatus().endpoint || store.settings.modalUrl));
    });
    const offLiveModels = subscribeLiveModelStatuses(setLiveModels);
    const offIncognito = subscribeIncognito((en) => setPrivateChat(en));
    const magicPair = consumeStartupMagicPairFromLocation();
    if (magicPair.consumed) {
      void resolveActiveHostBridge({ forceProbe: true }).then((res) => {
        if (res.reachable) toast(`🔗 ${res.notice}`);
      });
    }
    void runSystemDoctor()
      .catch(() => undefined)
      .then(() => runSilentBootAutoHeal())
      .then(() => ensureBrainReadyAutomatically())
      .then(() => runAlwaysReadyBoot({ skipDoctor: true, skipEngineProbe: true }))
      .finally(() => setAutopilotBadge(computeAutopilotBadge()));

    const runLiveSyncAndAutoDiscover = () => {
      // Wznowienie przerwanej sesji Modal/Colab na starcie WYŁĄCZNIE gdy polityka GPU zezwala na autostart ("auto")
      const allowAutoGpuBoot = isCloudGpuAutoWakeAllowed("boot", store.settings);
      const resumedModal = allowAutoGpuBoot ? resumeModalWakeIfNeeded() : null;
      if (resumedModal) {
        void resumedModal.then((st) => {
          if (st.state === "online") {
            markBrainVerifiedSuccess(st.latencyMs || 150);
            toast(`🟢 ${st.message || "Modal 72B gotowy!"}`);
            void probeAllConfiguredModelsLive(3200);
          }
        });
      }
      const resumedColab = allowAutoGpuBoot ? resumeColabBootIfNeeded() : null;
      if (resumedColab) {
        void resumedColab.then((res) => {
          if (res.ok && !res.alreadyOnline) {
            markBrainVerifiedSuccess(200);
            toast(`🚀 ${res.message}`);
            void probeAllConfiguredModelsLive(3200);
          }
        });
      }
      if (!resumedModal && !resumedColab && !busyRef.current) {
        void ensureBrainReadyAutomatically();
      }
      if (isColabConfigured() && !busyRef.current) {
        void checkActiveColabHealth(8000, { silent: true });
      }
      // Autonomiczne wykrywanie Colaba (nie przełącza na siłę, gdy polityka = manual)
      void tryAutonomousColabDiscovery().then((disc) => {
        if (disc.connected && disc.outcome?.ok) {
          setClipColabCode("");
          const srcTxt = disc.source === "live_server" ? "z Ubuntu :3230" : "automatycznie ze schowka";
          toast(`🚀 ${disc.outcome.message} (${srcTxt})`);
          void verifyActiveBrainLive({ force: true });
          void probeAllConfiguredModelsLive(3200);
        } else if (disc.fallbackClipCode) {
          setClipColabCode(disc.fallbackClipCode);
        }
      });
    };

    runLiveSyncAndAutoDiscover();
    void probeAllConfiguredModelsLive(3200);
    const initialGemKey = primaryKey("gemini");
    if (initialGemKey) {
      void resolveGeminiLiveModels(initialGemKey).catch(() => {});
    }
    const multiGemChecked = (() => {
      try {
        return localStorage.getItem("jarvis.multiGemSync.v1") === "1";
      } catch {
        return false;
      }
    })();
    if (
      hasColabApiCredentials() &&
      (!store.settings.keys?.modal?.trim() ||
        !(store.settings.keys?.modal || "").includes("jvllm_") ||
        !store.settings.keys?.gemini?.trim() ||
        (!multiGemChecked && !store.settings.keys?.gemini?.includes("\n")) ||
        !store.settings.colabQuotaProject?.trim() ||
        !store.settings.modalUrl?.trim() ||
        !store.settings.modalVoiceUrl?.trim())
    ) {
      void syncKeysFromGoogleAccount({ silent: true }).then((syncRes) => {
        if (syncRes?.ok) {
          try {
            localStorage.setItem("jarvis.multiGemSync.v1", "1");
          } catch {
            /* ignore */
          }
          void verifyActiveBrainLive({ force: true });
          void probeAllConfiguredModelsLive(3200);
        }
      });
    }
    if (store.settings.colabAutoStart && isCloudGpuAutoWakeAllowed("boot", store.settings)) {
      void maybeAutoStartColabInBackground("app-open").then((res) => {
        if (res?.ok && !res.alreadyOnline) {
          toast(`🚀 Colab uruchomiony automatycznie: ${res.message}`);
          void verifyActiveBrainLive({ force: true });
          void probeAllConfiguredModelsLive(3200);
        }
      });
    }

    // Żywy heartbeat co 20 s (wyłącznie gdy okno jest widoczne i GPU nie generuje właśnie odpowiedzi):
    // saldo CU, ping, VRAM, tok/s i auto-wykrywanie Colaba bez fałszywego rozłączania przy obciążonym GPU!
    const liveTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (busyRef.current) return;
      if (isColabConfigured()) {
        void checkActiveColabHealth(8000, { silent: true });
      } else {
        void tryAutonomousColabDiscovery().then((disc) => {
          if (disc.connected && disc.outcome?.ok) {
            setClipColabCode("");
            const srcTxt = disc.source === "live_server" ? "z Ubuntu :3230" : "automatycznie";
            toast(`🚀 ${disc.outcome.message} (${srcTxt})`);
            void verifyActiveBrainLive({ force: true });
            void probeAllConfiguredModelsLive(3200);
          }
        });
      }
    }, 20_000);

    const onVis = () => {
      if (document.visibilityState === "visible") {
        runLiveSyncAndAutoDiscover();
        if (!busyRef.current) void probeAllConfiguredModelsLive(3200);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", runLiveSyncAndAutoDiscover);
    const capSub = Capacitor.isNativePlatform()
      ? CapApp.addListener("resume", runLiveSyncAndAutoDiscover)
      : null;
    return () => {
      offReadiness();
      offColab();
      offColabAuto();
      offModal();
      offTel();
      offLiveModels();
      offIncognito();
      clearInterval(liveTimer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", runLiveSyncAndAutoDiscover);
      capSub?.then((s) => s.remove()).catch(() => {});
    };
  }, []);

  // Natychmiastowe odświeżenie statusu wszystkich modeli + katalogu Colab przy otwarciu popowera
  useEffect(() => {
    if (!showBrainPopover) return;
    void probeAllConfiguredModelsLive(2800);
    if (isColabConfigured()) {
      void fetchColabModelCatalog(4500).then(setColabCatalog);
    }
  }, [showBrainPopover]);

  useEffect(() => {
    loadVoices();
    // Voice Guardian — start aplikacji:
    // 1) Pierwsze uruchomienie bez wybranego głosu → przypnij na sztywno najlepszy polski
    //    „domyślny głos JARVISA" (jednorazowo), żeby od razu brzmiał spójnie i nie skakał.
    // 2) Później: sprawdź, czy przypięty głos wciąż istnieje; jeśli zniknął — najlepszy zamiennik.
    void (async () => {
      try {
        const inited = localStorage.getItem("jarvis.voice.init");
        if (!inited && !store.settings.voiceName?.trim()) {
          const { listSpeechVoices, bestPlVoiceName } = await import("./lib/voice");
          const best = bestPlVoiceName(await listSpeechVoices());
          // Flagę „zrobione" zapisz TYLKO, gdy realnie przypięliśmy głos. Gdy lista głosów jest
          // jeszcze pusta (zimny start), spróbuj ponownie przy następnym uruchomieniu.
          if (best) { localStorage.setItem("jarvis.voice.init", "1"); store.setSettings({ voiceName: best, voicePinned: true, voiceSystemPl: true }); }
          return; // pierwszy start — nie ma czego sprawdzać (przypiętego głosu)
        }
        const r = await checkPinnedVoice();
        if (r.changed && r.to) { store.setSettings({ voiceName: r.to }); toast(`🎤 Głos „${r.from}" zniknął — przełączono na ${r.to}.`); }
      } catch { /* brak głosów — zostaje systemowy */ }
    })();
    ensureNotifPerms();
    // Okno na telefonie (nie „strona w przeglądarce"): pasek stanu jako lity ciemny
    // pasek, a treść RENDEROWANA PONIŻEJ niego (overlay:false) — system sam pilnuje
    // marginesów, więc nic nie chowa się pod paskiem stanu ani nawigacji.
    if (Capacitor.isNativePlatform()) {
      StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: "#04070f" }).catch(() => {});
    }
    const dispose = registerIntents(
      (text) => {
        const clean = text.trim();
        if (!clean) return;
        setExternalDraft({ id: Date.now(), text: clean });
        toast("📥 Wczytano polecenie ze skrótu — sprawdź i wyślij (Enter).");
      },
      () => {
        if (!readinessRef.current.isChatUnlocked) {
          toast(`🔒 ${readinessRef.current.headline}`);
          return;
        }
        stopSpeaking();
        feedback("wake");
        const text = "Tak? Słucham.";
        const id = uid();
        setLiveId(id);
        setMessages((m) => [...m, { id, role: "assistant", text, tools: ["wake"], createdAt: Date.now() }]);
        if (store.settings.speak) void speak(text, store.settings).catch(() => {});
        if (micSupported) startListening(false);
      },
      () => {
        const g = evaluateFeatureGate("boss", { brainStage: readinessRef.current.stage });
        if (g.locked) { toast(g.reason); return; }
        stopSpeaking();
        stopListening();
        setShowBoss(true);
      },
      (pairingUrl) => { void handleAutonomousColabConnect(pairingUrl, "deep-link 1 klik"); },
      (ubuntuUrl) => {
        if (/^jarvis-live:\/\//i.test(ubuntuUrl)) {
          void applyHostMagicPairInput(ubuntuUrl, { probe: true })
            .then((res) => {
              toast(res.message);
              if (res.ok) void verifyActiveBrainLive({ force: true });
            })
            .catch(() => toast("⚠ Nie udało się sparować Magic Linkiem hosta."));
          return;
        }
        void import("./lib/ubuntuQrPair")
          .then(({ applyUbuntuPairUri }) => applyUbuntuPairUri(ubuntuUrl))
          .then((res) => {
            toast(res.message);
            if (res.ok) void verifyActiveBrainLive({ force: true });
          })
          .catch(() => toast("⚠ Nie udało się sparować z Ubuntu."));
      },
      (modalUrl) => {
        void connectModalFromInput(modalUrl)
          .then((res) => {
            toast(res.message);
            if (res.ok) void verifyActiveBrainLive({ force: true });
          })
          .catch(() => toast("⚠ Nie udało się sparować serwera Modal."));
      },
    );
    if (store.settings.backgroundWake) startBackgroundWake();
    // Bramka zgód i podgląd kroków agenta.
    setConsentHandler((req) => new Promise((resolve) => setPendingConsent({ req, resolve })));
    setStepListener((tool) => setStep(tool));

    // Autopilot sprzedaży — raz dziennie sam robi zadania z leadów (telefony,
    // follow-upy) i domyka nieaktualne. Cicho; dyskretny toast tylko gdy coś dodał.
    try {
      const r = autoPlanDaily();
      if (r && (r.added || r.completed)) toast(autoPlanSummary(r));
    } catch { /* nie blokuj startu */ }

    // Proaktywne powitanie + opcjonalny auto-nasłuch po otwarciu (wyłącznie gdy silnik AI przeszedł etap gotowości!).
    const t = setTimeout(() => {
      const st = store.settings;
      const ready = readinessRef.current.isChatUnlocked;
      if (st.proactiveOnOpen && messagesRef.current.length === 0 && ready) {
        cue("wake"); // sygnał „systemy online"
        const text = buildGreeting();
        const id = uid();
        setLiveId(id);
        setMessages((m) => [...m, { id, role: "assistant", text, tools: ["proactive"], createdAt: Date.now() }]);
        if (st.speak) void speak(text, st).catch(() => {});
        markShown("tasks"); markShown("cards"); markShown("event");
      }
      if (st.autoListenOnOpen && micSupported && ready) startListening(st.wakeWord);
    }, 800);

    return () => {
      clearTimeout(t);
      dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // === Proaktywny Agent: JARVIS sam się odzywa w trakcie pracy ===
  const openProactiveScreen = useCallback((screen?: NudgeScreen) => {
    if (screen === "goals") {
      setShowGoalStatus(true);
      return;
    }
    openScreen(screen === "sales" ? "sales" : screen === "cards" ? "cards" : screen === "tasks" ? "tasks" : "panels");
  }, [openScreen, setShowGoalStatus]);
  useEffect(() => {
    recordActiveDay(); // licznik serii dni (nawyk) — raz dziennie
    const tick = () => {
      void runProactiveNotifications().catch(() => {});
      try { runPredictionCycleOnStore(); } catch { /* nie blokuj ticku proaktywnego */ }
      void refreshResumableGoals().catch(() => {});
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (busyRef.current || !readinessRef.current.isChatUnlocked) return;
      const n = nextNudge();
      if (!n) return;
      markShown(n.kind);
      const id = uid();
      setLiveId(id);
      setMessages((m) => [...m, { id, role: "assistant", text: n.text, tools: ["proactive"], createdAt: Date.now() }]);
      if (n.speak && store.settings.speak) void speak(n.text, store.settings).catch(() => {});
      toast("📌 JARVIS się odezwał", { label: "Otwórz", onClick: () => openProactiveScreen(n.screen) });
    };
    const first = setTimeout(tick, 12_000);
    const iv = setInterval(tick, 90_000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [openProactiveScreen]);

  const attachImage = async () => {
    const img = await capturePhoto();
    if (img) setPendingImage(img);
  };
  const attachImageFile = async (file: File) => {
    const img = await readImageFile(file);
    if (img) {
      setPendingImage(img);
      toast("📷 Załączono obraz — napisz pytanie i wyślij.");
    } else {
      toast("⚠ Obsługiwane są obrazy do 12 MB (PNG/JPG/WebP).");
    }
  };

  // Sprint 2 / Live Vision („Pokaż Jarvisowi”): 1 klik lub „popatrz na to” → tylna kamera + krótka instrukcja głosowa.
  const handleLiveVision = async (question?: string) => {
    stopSpeaking();
    setBusy(true);
    setStep("👁 Otwieram tylną kamerę…");
    try {
      const res = await runLiveVision(question);
      if (!res) {
        toast("Anulowano podgląd z kamery.");
        return;
      }
      const userId = uid();
      const replyId = uid();
      setLiveId(replyId);
      setMessages((m) => [
        ...m,
        { id: userId, role: "user", text: `👁 ${res.question}`, image: res.image, createdAt: Date.now() },
        { id: replyId, role: "assistant", text: res.text, tools: ["live_vision"], via: res.via, createdAt: Date.now() },
      ]);
      if (store.settings.speak) void speak(res.spokenText, store.settings).catch(() => {});
    } catch (e) {
      toast(`⚠ Live Vision: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setStep(null);
      setBusy(false);
    }
  };

  // Motyw interfejsu (ciemny Obsidian, Jasny, Editorial Boutique, motywy akcentowe).
  useEffect(() => {
    const b = document.body;
    ["theme-light", "theme-editorial", "theme-nexus", "theme-gold", "theme-green", "theme-red", "theme-purple", "theme-matrix", "theme-amber", "theme-ocean", "theme-rose", "theme-retro", "theme-xp", "theme-nord", "theme-sunset", "theme-aurora"].forEach((c) => b.classList.remove(c));
    if (settings.theme && settings.theme !== "default") b.classList.add(`theme-${settings.theme}`);
  }, [settings.theme]);

  // Trwałość: zapisuj aktywną rozmowę do historii (najnowsze pierwsze).
  // Czat prywatny pomijamy — z założenia nie zostawia śladu w historii.
  useEffect(() => {
    if (!messages.length || privateChat) return;
    upsertChat({
      id: activeId,
      title: titleFrom(messages),
      messages: messages.slice(-100),
      updatedAt: Date.now(),
    });
  }, [messages, activeId, privateChat]);

  const genAbortRef = useRef<AbortController | null>(null);
  const openLiveRef = useRef<(view?: LiveView, mode?: ConversationMode) => void>(() => {});
  const endLiveSessionRef = useRef<() => void>(() => {});

  // --- Wysłanie polecenia do JARVIS-a (agentowa pętla) ---
  const handleSend = async (
    text: string,
    opts?: { council?: boolean; research?: boolean; multiStep?: boolean; historyLimit?: number },
  ) => {
    setInterim("");
    stopSpeaking();
    buzz(14); // subtelna haptyka przy wysłaniu

    if (isStopCommand(text)) {
      if (getActiveGraceWindows().length > 0) {
        cancelGraceWindow();
        toast("🛑 Zatrzymano akcję w Oknie Łaski.");
      }
      stopGeneration();
      return;
    }

    const liveFold = text
      .toLowerCase()
      .replace(/ą/g, "a").replace(/ć/g, "c").replace(/ę/g, "e").replace(/ł/g, "l")
      .replace(/ń/g, "n").replace(/ó/g, "o").replace(/ś/g, "s").replace(/[źż]/g, "z")
      .replace(/[!?. ,]+/g, " ")
      .trim();
    if (/^(?:(?:hej|ok|ej)\s+)?(?:jarvis\s+)?(?:(?:wlacz|otworz|odpal|uruchom)\s+)?(?:rozmow[ae]\s+na\s+zywo|tryb\s+na\s+zywo|live\s+voice)$/.test(liveFold)) {
      openLiveRef.current("full");
      return;
    }

    // Natychmiastowe komendy lokalne 0 ms bez LLM („dodaj zadanie: …”, „dodaj notatkę: …”, komendy systemu/UI/WOW)
    const localCmd = !pendingImageRef.current ? parseLocalToolCommand(text) : null;
    if (localCmd) {
      const userId = uid();
      const replyId = uid();
      setLiveId(replyId);
      let out = "";
      if (localCmd.name === "ui_command") {
        const uiAct = localCmd.input;
        if (uiAct.type === "preset") {
          applyLayoutPreset(uiAct.preset);
          out = `✅ Przełączono układ przestrzeni roboczej na tryb **${uiAct.preset.toUpperCase()}**.`;
        } else if (uiAct.type === "split") {
          setSplitEnabled(uiAct.open);
          out = uiAct.open ? "✅ Otworzono wielopanelowy **Split-View** obok rozmowy." : "✅ Zamknięto Split-View.";
        } else if (uiAct.type === "right") {
          setRightPanelOpen(uiAct.open);
          out = uiAct.open ? "✅ Otworzono **Prawy Panel Kontekstowy**." : "✅ Ukryto Prawy Panel Kontekstowy.";
        } else if (uiAct.type === "bottom") {
          setBottomPanelOpen(uiAct.open);
          out = uiAct.open ? "✅ Otworzono **Dolny Panel Roboczy**." : "✅ Ukryto Dolny Panel Roboczy.";
        } else if (uiAct.type === "wow_showcase") {
          setShowcaseAutoStart(uiAct.autoStart);
          openScreen("showcase");
          out = "✨ Uruchamiam **Live Director — 5-Aktowy Pokaz WOW** (Sprzęt → Ghost AR → Inżynieria 3D .STL → Samorozwój AI → QR R4).";
        } else if (uiAct.type === "chaos_failover") {
          out = "⚡ Uruchamiam **Test Odporności (Chaos Failover)** — odcinam główny węzeł na 15 s i mierzę przejęcie zapasowego modelu…";
          void triggerChaosFailoverTest({ cutoffDurationMs: 15_000 })
            .then((res) => {
              const summary = res.ok
                ? `⚡ **Chaos Failover ZALICZONY** w **${res.switchLatencyMs} ms**: odcięto \`${res.cutProvider}\` (${res.cutKeySlot}) → przejęto przez **${res.failoverTargetProvider}** (\`${res.failoverTargetModel}\`).\n> ${res.responsePreview}`
                : `⚠ **Chaos Failover nieudany**: ${res.responsePreview || "brak odpowiedzi zapasowego modelu."}`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: summary } : x)));
              if (store.settings.speak && res.ok) {
                void speak(`Przełączono awaryjnie na ${res.failoverTargetProvider} w ${res.switchLatencyMs} milisekund.`, store.settings).catch(() => {});
              }
            })
            .catch(() => {});
        } else if (uiAct.type === "engineer_eye") {
          stopSpeaking();
          out = "👁 Przechwytuję obraz pulpitu (`DISPLAY=:0`) do analizy **Oka Inżyniera**…";
          void runEngineerEyeVision()
            .then((res) => {
              const summary = res.ok
                ? `👁 **Oko Inżyniera (${res.model}, ${res.latencyMs} ms):**\n${res.analysisText}`
                : `⚠ **Oko Inżyniera:** ${res.error || "nie udało się przeanalizować ekranu."}`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: summary } : x)));
              if (store.settings.speak && res.ok && res.analysisText) {
                void speak(res.analysisText, store.settings).catch(() => {});
              }
            })
            .catch(() => {});
        } else if (uiAct.type === "live_autonomous") {
          unlockFullOwnerAutonomy();
          const hasGeminiLive = Boolean(primaryKey("gemini").trim());
          store.setSettings({
            provider: hasGeminiLive ? "gemini" : "nvidia",
            model: hasGeminiLive ? "gemini-2.5-flash" : "nvidia/nemotron-3.5-lightning-30b-a3b",
            speak: true,
            liveVoiceEngine: hasGeminiLive ? "gemini" : "loop",
            liveVoiceBargeIn: true,
            colabTtsVoice: "pl-PL-MarekNeural",
          });
          openLiveRef.current("full", "live");
          out = hasGeminiLive
            ? "🎙 Uruchomiono **Gemini Live (audio↔audio)** z pełną pamięcią relacyjną, charakterem JARVIS-a i autonomią `UNRESTRICTED`."
            : "🎙 Uruchomiono **Rozmowę na Żywo** na ultraszybkim **NVIDIA Nemotron 3.5 Lightning 30B (~410 ms)** + głos **Marek PL** w trybie pełnej autonomii `UNRESTRICTED`.";
        } else if (uiAct.type === "free_api_hub") {
          void import("./lib/omni/freeApiNetwork").then(({ getFreeApiHubReport }) => {
            const keys = store.settings.keys || {};
            const rep = getFreeApiHubReport({
              nvidia: Boolean(keys.nvidia?.trim()),
              cohere: Boolean(keys.cohere?.trim()),
              gemini: Boolean(keys.gemini?.trim()),
              groq: Boolean(keys.groq?.trim()),
              openrouter: Boolean(keys.openrouter?.trim()),
              ollama: Boolean(store.settings.ollamaUrl?.trim()),
            });
            setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: rep.summaryText } : x)));
          }).catch(() => {});
          out = "🆓 Sprawdzam status wszystkich darmowych API (0 zł)…";
        } else if (uiAct.type === "voice_stop") {
          stopSpeaking();
          out = "🔇 Wyciszono bieżącą wypowiedź głosową JARVIS-a.";
        } else if (uiAct.type === "open_module_window") {
          const targetMod = String(uiAct.moduleId || "forge");
          const label = String(uiAct.label || targetMod);
          if (uiAct.separate === false && targetMod !== "forge") {
            openScreen(targetMod);
            out = `🪟 Przełączyłem do modułu **${label}**.`;
          } else {
            void import("./lib/windowRegistry").then(async ({ openModuleSmart }) => {
              const res = await openModuleSmart(targetMod, {
                forceSeparate: true,
                fallbackInCurrentWindow: () => {
                  openScreen(targetMod);
                },
              });
              const msg = res.mode === "separate"
                ? `🪟 Otworzyłem **${label}** w osobnym oknie desktopowym.`
                : `🪟 Przełączyłem do modułu **${label}** w bieżącym oknie.`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }).catch(() => {});
            out = `🪟 Otwieram **${label}** w osobnym oknie…`;
          }
        } else if (uiAct.type === "window_manager") {
          void import("./lib/desktop").then(async ({ listModuleWindowsOnPc }) => {
            const wins = await listModuleWindowsOnPc();
            const listTxt = wins.length
              ? wins.map((w) => `• **${w.moduleId}**`).join("\n")
              : "Brak dodatkowych okien modułów (aktywne jest tylko główne okno JARVIS).";
            setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: `🪟 **Menedżer Okien JARVIS 7.0:**\n${listTxt}` } : x)));
          }).catch(() => {});
          out = "🪟 Sprawdzam otwarte okna JARVIS-a…";
        } else if (uiAct.type === "daily_free_improver") {
          const act = uiAct.action === "run" ? "run" : "status";
          void import("./lib/forgeClient").then(async ({ fetchDailyImproverStatus, runDailyImproverCycle }) => {
            if (act === "run") {
              const r = await runDailyImproverCycle();
              const msg = r.ok && r.run
                ? `🆓 **Codzienny Ulepszacz (0,00 PLN):** zakończono cykl **${r.run.focus}** — wygenerowano **${r.run.findings.length}** propozycji ulepszeń (modele: ${r.run.modelsUsed.join(", ")}).`
                : `⚠ Nie udało się uruchomić cyklu darmowych ulepszeń: ${r.reason || r.error || "serwer Forge offline"}.`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            } else {
              const st = await fetchDailyImproverStatus();
              const msg = st.ok
                ? `🆓 **Darmowe Limity (0,00 PLN):** dzisiaj **${st.todayQuota?.totalCalls || 0}/${st.config?.maxCallsPerDay || 24}** wywołań. Aktywne: **${(st.providers || []).filter((p) => p.status === "READY_FREE").map((p) => p.id).join(", ") || "brak"}**. Ostatni cykl: **${st.latestRun ? `${st.latestRun.focus} (${st.latestRun.findings.length} ulepszeń)` : "jeszcze brak"}**.`
                : `⚠ Serwer Forge (:3220) nie odpowiada — otwórz Forge lub uruchom \`node forge/daily-free-improver.mjs --status\`.`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }
          }).catch(() => {});
          out = act === "run"
            ? "🆓 Uruchamiam cykl darmowych modeli (0,00 PLN)…"
            : "🆓 Sprawdzam status codziennych darmowych limitów…";
        } else if (uiAct.type === "nonstop_queue") {
          const act = uiAct.action;
          void import("./lib/forgeClient").then(async ({ fetchNonstopQueueStatus, updateNonstopQueueConfig }) => {
            if (act === "enable" || act === "disable") {
              const st = await updateNonstopQueueConfig({ enabled: act === "enable" });
              const msg = st.ok
                ? (act === "enable"
                    ? `🟢 **Autonomiczna praca 24/7 (0,00 PLN): WŁĄCZONA** — w kolejce ${st.counts?.pending ?? 0}/${st.counts?.total ?? 120} zadań.`
                    : "⏸ **Autonomiczna praca 24/7: WYŁĄCZONA** — wszystkie darmowe limity są teraz wolne dla innych projektów.")
                : `⚠ Serwer Forge (:3220) nie odpowiada: ${st.error || "offline"}.`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            } else {
              const st = await fetchNonstopQueueStatus();
              const msg = st.ok
                ? `🔁 **Kolejka 24/7 (0,00 PLN, Epoka #${st.epoch ?? 1}):** ${st.config?.enabled ? "WŁĄCZONA" : "WYŁĄCZONA"} · ukończono **${st.counts?.completed ?? 0}/${st.counts?.total ?? 120}** · stan: **${st.queueState}**.`
                : `⚠ Serwer Forge (:3220) nie odpowiada: ${st.error || "offline"}.`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }
          }).catch(() => {});
          out = act === "disable"
            ? "⏸ Wstrzymuję autonomiczną pracę 24/7…"
            : act === "enable"
              ? "🟢 Włączam autonomiczną pracę 24/7…"
              : "🔁 Sprawdzam status kolejki 24/7…";
        } else if (uiAct.type === "voice_autonomy") {
          const enable = Boolean(uiAct.unrestricted);
          if (enable) {
            unlockFullOwnerAutonomy();
            out = "⚡ **Rozszerzone uprawnienia sesji aktywne** — wykonuję akcje robocze płynnie. Twarde bariery (hasła, 2FA, sekrety `.env`, płatności > 0 PLN) pozostają nienaruszone.";
          } else {
            store.setSettings({ autonomyProfile: "STANDARD", bossFullAccess: false, requireConsentAlways: true });
            out = "🛡 **Tryb bezpieczny aktywny** — przed ważnymi zmianami poproszę o Twoje potwierdzenie głosem.";
          }
        } else if (uiAct.type === "incognito") {
          const en = Boolean(uiAct.enabled);
          setIncognitoActive(en);
          setPrivateChat(en);
          if (en) {
            setMessages([]);
            setActiveId(uid());
            setLiveId(null);
            out = "🕶 **Tryb Incognito WŁĄCZONY** — rozmowa nie jest zapisywana do historii, pamięci ani Dysku Google.";
          } else {
            out = "💾 **Tryb Incognito WYŁĄCZONY** — wracam do normalnych rozmów z pamięcią.";
          }
        } else if (uiAct.type === "unfiltered_free_mode") {
          const r = enableOneClickUnfilteredFreeMode({ withIncognito: uiAct.withIncognito });
          if (uiAct.withIncognito) {
            setPrivateChat(true);
            setMessages([]);
            setActiveId(uid());
            setLiveId(null);
          }
          out = r.message;
        } else if (uiAct.type === "live_problem_solve") {
          void import("./lib/forgeClient").then(async ({ fetchDailyImproverStatus }) => {
            const st = await fetchDailyImproverStatus().catch(() => null);
            const msg = st?.ok
              ? `🩺 **Diagnostyka systemu:** Forge **ONLINE** (:3220), darmowe limity dzisiaj **${st.todayQuota?.totalCalls || 0}/${st.config?.maxCallsPerDay || 24}** (0,00 PLN). W rozmowie na żywo powiedz „zdiagnozuj problem”, aby sprawdzić RAM, Ollama i logi RAM.`
              : "🩺 **Diagnostyka systemu:** serwer Forge (:3220) nie odpowiada. W rozmowie na żywo powiedz „zdiagnozuj problem”, aby sprawdzić usługi systemd, RAM i logi.";
            setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
          }).catch(() => {});
          out = "🩺 Uruchamiam szybką diagnostykę systemu…";
        } else if (uiAct.type === "sleep_cycle") {
          void import("./lib/sleepCompute").then(async ({ runHypocampusSleepCycle }) => {
            const rep = await runHypocampusSleepCycle();
            setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: rep.morningBreakthroughReport } : x)));
          }).catch(() => {});
          out = "🌙 Uruchamiam Cykl Snu Hipokampu — układam wątki dnia i szykuję Poranny Raport Przełomów…";
        } else if (uiAct.type === "cloud_backup") {
          if (uiAct.action === "status") {
            out = "☁ Sprawdzam status nieśmiertelnej kopii w chmurze…";
            void desktop()?.cloudBackupStatus?.().then((st) => {
              const msg = st?.summary
                ? `☁ **Status kopii w chmurze:** ${st.summary}`
                : "☁ **Kopia w chmurze:** jeszcze nie wykonana. Powiedz *„zapisz kopię w chmurze”*.";
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }).catch(() => {});
          } else {
            out = "☁ Wysyłam nieśmiertelną kopię JARVIS 7.0 do chmury (GitHub Private + Google Drive + USB)…";
            void desktop()?.cloudBackupNow?.({ reason: "command" }).then((st) => {
              const msg = st?.ok
                ? `✅ **Kopia zapisana w chmurze:** ${st.summary || "gotowe"}`
                : `⚠ **Błąd kopii w chmurze:** ${st?.error || "brak połączenia"}`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }).catch(() => {});
          }
        } else if (uiAct.type === "memory_forever_list") {
          const pinnedList = listForeverMemories();
          const totalCount = (store.data.memory || []).filter((f) => !f.invalid_at).length;
          if (!pinnedList.length) {
            out = `🧠 **Pamięć trwała (NA ZAWSZE):** pusta (wszystkich aktywnych faktów: ${totalCount}).\n\nPowiedz np. *„zapamiętaj na zawsze, że mój pies to Burek”* albo *„zapomnij …”*, aby usunąć.`;
          } else {
            const lines = pinnedList.map((f) => `- ${f.forever ? "🔒 **NA ZAWSZE**" : "📌"} **${f.key}**: ${f.value}`);
            out = `🧠 **Pamięć trwała (${pinnedList.length} z ${totalCount} aktywnych faktów):**\n${lines.join("\n")}\n\nPowiedz *„zapomnij <temat>”*, aby trwale usunąć.`;
          }
        } else if (uiAct.type === "memory_sync") {
          if (uiAct.action === "push") {
            out = "☁ Synchronizuję pamięć JARVIS-a z Dyskiem Google (`JARVIS_Autonomous_Memory_Vault`)…";
            void import("./lib/autonomousDriveMemory").then(async ({ pushMemoryToGoogleDriveNow }) => {
              const res = await pushMemoryToGoogleDriveNow("manual-command");
              const msg = res.ok
                ? `✅ **Pamięć zsynchronizowana z Dyskiem Google:** folder \`JARVIS_Autonomous_Memory_Vault\` (\`${res.folderId || "?"}\`), rekordów: **${res.recordsCount ?? 0}**.`
                : `⚠ **Błąd synchronizacji pamięci:** ${res.message}`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }).catch(() => {});
          } else {
            out = "☁ Sprawdzam status pamięci lokalnej i na Dysku Google…";
            void import("./lib/autonomousDriveMemory").then(async ({ refreshDriveMemoryStatus }) => {
              const st = await refreshDriveMemoryStatus();
              const when = st.lastSyncedAt ? new Date(st.lastSyncedAt).toLocaleString("pl-PL") : "jeszcze brak zapisu";
              const msg = st.folderId
                ? `☁ **Pamięć Google Drive (\`${st.folderName}\`):** status **${st.status}**, folder ID: \`${st.folderId}\`, plik JSON: \`${st.fileId || "tworzenie..."}\`, ostatni zapis: **${when}**, rekordów: **${st.recordsCount}**.`
                : `⚠ **Pamięć Google Drive:** ${st.lastError || "oczekuje na pierwsze połączenie desktopowe."}`;
              setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
            }).catch(() => {});
          }
        } else if (uiAct.type === "power_toolkit_list") {
          void import("./lib/powerToolkit").then(({ POWER_TOOLKIT_CATALOG }) => {
            const lines = POWER_TOOLKIT_CATALOG.map((item) => `- **${item.name}** (\`${item.id}\`, dział: *${item.domain}*)`);
            const msg = `🧰 **Inżynierski Power Toolkit (${POWER_TOOLKIT_CATALOG.length} narzędzi lokalnych, 0 ms):**\n${lines.join("\n")}`;
            setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: msg } : x)));
          }).catch(() => {});
          out = "🧰 Ładuję katalog narzędzi inżynierskich…";
        } else if (uiAct.type === "colab_auto") {
          if (uiAct.action === "status") {
            const st = getColabStatus();
            const actProv = store.settings.provider;
            const actMod = store.settings.model || "auto";
            out = st.state === "online"
              ? `🟢 **Google Colab GPU ONLINE** (${st.gpu || "GPU"} · ${st.model || "model"} · opóźnienie ${st.latencyMs || "?"} ms).`
              : `ℹ **Google Colab GPU: ${st.state.toUpperCase()}** (${hasColabApiCredentials() ? "token OAuth gotowy" : "brak tokenu OAuth na dysku"}). Aktywny mózg zapasowy: **${actProv}** (\`${actMod}\`).`;
          } else if (uiAct.action === "disconnect") {
            const { stopActiveColabRuntime } = await import("./lib/colabAutoLauncher");
            const res = await stopActiveColabRuntime();
            out = res.message;
          } else {
            out = "🤖 Łączę autonomicznie z **Google Colab GPU** (tryb bez przeglądarki · auto-retry)…";
            void import("./lib/colabAutoLauncher")
              .then((m) => m.autonomousConnectColabResilient())
              .then((res) => {
                setMessages((m) =>
                  m.map((x) =>
                    x.id === replyId
                      ? { ...x, text: res.ok ? `✅ ${res.message}` : `ℹ ${res.message}` }
                      : x,
                  ),
                );
              })
              .catch(() => {});
          }
        } else if (uiAct.type === "time") {
          out = `🕒 Jest teraz **${new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}**.`;
        } else if (uiAct.type === "date") {
          out = `📅 Dzisiaj jest **${new Date().toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}**.`;
        }
      } else {
        out = await runTool(localCmd.name, localCmd.input);
      }
      setMessages((m) => [
        ...m,
        { id: userId, role: "user", text, createdAt: Date.now() },
        { id: replyId, role: "assistant", text: out, tools: [localCmd.name], createdAt: Date.now() },
      ]);
      const silentUiCmd = localCmd.name === "ui_command" && localCmd.input?.type === "voice_stop";
      if (store.settings.speak && !silentUiCmd) void speak(out, store.settings).catch(() => {});
      return;
    }

    // Pełna autonomia: wklejenie klucza API, linku jarvis-colab://, jarvis-ubuntu:// lub adresu Ollamy
    // prosto do czatu automatycznie konfiguruje mózg BEZ wysyłania sekretu do żadnego modelu!
    if (!pendingImageRef.current && looksLikeConnectInput(text)) {
      const maskedLabel = /^https?:\/\/|^jarvis-/i.test(text.trim())
        ? "🔗 [Link konfiguracyjny — połączono]"
        : "🔑 [Klucz API — bezpiecznie ukryty]";
      const replyId = uid();
      setBusy(true);
      setLiveId(replyId);
      setMessages((m) => [
        ...m,
        { id: uid(), role: "user", text: maskedLabel, createdAt: Date.now() },
        { id: replyId, role: "assistant", text: "⏳ Rozpoznaję i automatycznie podłączam konfigurację…", tools: ["auto_setup"], createdAt: Date.now() },
      ]);
      try {
        const conn = await connectAnything(text);
        if (conn.ok) await verifyActiveBrainLive({ force: true });
        const finalMsg = conn.ok
          ? `${conn.message}\n\n✅ Wszystko skonfigurowane — możesz teraz normalnie pisać lub rozmawiać na żywo!`
          : `⚠ ${toPlainPolishIssue(conn.message)}`;
        setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: finalMsg } : x)));
        toast(conn.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    const reply = applyInterfaceCommand(text);
    if (reply) {
      const userId = uid();
      const replyId = uid();
      setLiveId(replyId);
      setMessages((m) => [...m, { id: userId, role: "user", text, createdAt: Date.now() }, { id: replyId, role: "assistant", text: reply, tools: ["interfejs"], createdAt: Date.now() }]);
      if (store.settings.speak) void speak(reply, store.settings).catch(() => {});
      return;
    }

    if (!pendingImageRef.current) {
      const taskCmd = await handleAutonomousTaskCommand(text, "chat");
      if (taskCmd.handled && taskCmd.text) {
        const replyId = uid();
        setLiveId(replyId);
        setMessages((m) => [
          ...m,
          { id: uid(), role: "user", text, createdAt: Date.now() },
          { id: replyId, role: "assistant", text: taskCmd.text || "", tools: ["task_control"], taskId: taskCmd.taskId, createdAt: Date.now() },
        ]);
        if (store.settings.speak) void speak(taskCmd.spokenText || taskCmd.text || "", store.settings).catch(() => {});
        return;
      }
    }

    if (isGoalProgressRequest(text)) {
      let report: string;
      try { report = formatGoalProgress(await loadGoalsNewestFirst()); }
      catch { report = "Nie udało się odczytać zapisanego postępu zadania."; }
      const replyId = uid();
      setLiveId(replyId);
      setMessages((m) => [...m, { id: uid(), role: "user", text, createdAt: Date.now() }, { id: replyId, role: "assistant", text: report, tools: ["postęp"], createdAt: Date.now() }]);
      if (store.settings.speak) void speak(report, store.settings).catch(() => {});
      return;
    }

    // Komenda: „przeczytaj na głos: <tekst>" — odczytaj DOSŁOWNIE podany tekst (TTS, bez mózgu, bez kosztu).
    const toRead = parseReadAloud(text);
    if (toRead) {
      const id = uid();
      setMessages((m) => [...m, { id, role: "assistant", text: "🔊 Czytam na głos.", tools: ["tryb"], createdAt: Date.now() }]);
      void speak(toRead, { ...store.settings, speak: true }).catch(() => {});
      return;
    }

    // Komenda głosowa przełączenia trybu osobowości (Bojowy / Kumpel / Adwokat Diabła / Auto).
    const soulCmd = parseVoicePersonalityCommand(text);
    if (soulCmd) {
      store.setSettings({ personalityMode: soulCmd });
      const msg =
        soulCmd === "AUTO"
          ? "Przełączyłem osobowość na tryb automatyczny. Sam dobiorę styl do tematu."
          : `Tryb ${PERSONALITY_MODES[soulCmd].label} aktywny (${PERSONALITY_MODES[soulCmd].shortHint}).`;
      const id = uid();
      setLiveId(id);
      setMessages((m) => [
        ...m,
        { id: uid(), role: "user", text, createdAt: Date.now() },
        { id, role: "assistant", text: msg, tools: ["osobowość"], createdAt: Date.now() },
      ]);
      if (store.settings.speak) void speak(msg, store.settings).catch(() => {});
      return;
    }

    // Etapy blokady: NIGDY nie wysyłaj wiadomości do niegotowego czatu AI — poinformuj jasno!
    if (!readinessRef.current.isChatUnlocked && !isPrivateModeCommand(text)) {
      toast(`🔒 ${readinessRef.current.headline}`);
      return;
    }

    // ⬢ „Szef" (wpisane lub wypowiedziane) → przywołaj pełnoekranowego agenta głosowego.
    if (isBossSummon(text)) { setShowBoss(true); return; }

    if (store.settings.tips !== false && tipCountRef.current < 4) {
      const ct = contextualTipNow(text);
      if (ct) { recordTipShown(ct.id); tipCountRef.current += 1; setTip(ct); }
    }

    if (store.settings.tips !== false) {
      const d = detectDecision(text);
      if (d) setDecision(d);
    }

    // Komenda „Narada: <temat>” → Rada Ekspertów (3 role równolegle + werdykt <= 30 s + rozwijana karta).
    const naradaTopic = parseNaradaCommand(text);
    if (naradaTopic) {
      const userId = uid();
      const replyId = uid();
      setBusy(true);
      setLiveId(replyId);
      setCouncilStep("🏛 Rada Ekspertów — Inżynier, Strateg i Krytyk debatują równolegle…");
      setMessages((m) => [
        ...m,
        { id: userId, role: "user", text, createdAt: Date.now() },
        { id: replyId, role: "assistant", text: "🏛 Zwołuję Radę Ekspertów…", tools: ["expert_council"], createdAt: Date.now() },
      ]);
      try {
        const res = await runExpertCouncil(naradaTopic, { onProgress: setCouncilStep });
        markBrainVerifiedSuccess();
        setMessages((m) =>
          m.map((x) => (x.id === replyId ? { ...x, text: res.verdict, council: res.council } : x)),
        );
        if (store.settings.speak) void speak(res.spokenVerdict, store.settings).catch(() => {});
      } catch (e) {
        const errMsg = `⚠ ${markBrainRuntimeFailure(e)}`;
        setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, text: errMsg } : x)));
      } finally {
        setCouncilStep(null);
        setBusy(false);
      }
      return;
    }

    // OMNI-PILOT (desktop Linux/Windows): sub-30ms Refleks Głosowy kursora/myszy/okien + Visual Grounding + Autopilot.
    if (isDesktop() && !pendingImageRef.current) {
      const { executeOmniVoiceCommand } = await import("./lib/omniPilot");
      const omni = await executeOmniVoiceCommand(text);
      if (omni.handled) {
        const replyId = uid();
        setLiveId(replyId);
        setMessages((m) => [
          ...m,
          { id: uid(), role: "user", text, createdAt: Date.now() },
          { id: replyId, role: "assistant", text: omni.text || "Gotowe.", tools: ["omni_pilot"], createdAt: Date.now() },
        ]);
        if (store.settings.speak && omni.spokenText) {
          void speak(omni.spokenText, store.settings).catch(() => {});
        }
        return;
      }
    }

    // Trwałe cele wieloetapowe (voiceCognition → agentPlanner → goalRuntime): rozpocznij / postęp / pauza / wznów / co dalej.
    if (!pendingImageRef.current) {
      const goalCmd = await handleVoiceOrChatGoalCommand(text);
      if (goalCmd.handled) {
        const replyId = uid();
        setLiveId(replyId);
        setMessages((m) => [
          ...m,
          { id: uid(), role: "user", text, createdAt: Date.now() },
          { id: replyId, role: "assistant", text: goalCmd.text || "Gotowe.", tools: ["goal_runtime"], createdAt: Date.now() },
        ]);
        if (store.settings.speak && goalCmd.spokenText) {
          void speak(goalCmd.spokenText, store.settings).catch(() => {});
        }
        return;
      }
    }

    // Komenda głosowa „popatrz na to [pytanie]” → Live Vision (tylna kamera + krótka instrukcja głosowa).
    const visionCmd = parseLiveVisionCommand(text);
    if (visionCmd.matched) {
      await handleLiveVision(visionCmd.question);
      return;
    }

    // Komenda „w tle: <zadanie>” / „narada w tle: <temat>” → Kolejka Misji w Tle (natychmiastowy Refleks + karta akcji po ukończeniu).
    const bgCmd = parseBackgroundMissionCommand(text);
    if (bgCmd) {
      const queued = missionQueue.enqueue({
        kind: bgCmd.kind,
        prompt: bgCmd.prompt,
        runner: async () => {
          if (bgCmd.kind === "narada") {
            const res = await runExpertCouncil(bgCmd.prompt);
            return { text: res.verdict, spokenSummary: res.spokenVerdict, council: res.council };
          }
          const res = await askJarvis([{ role: "user", content: bgCmd.prompt }]);
          return { text: res.text };
        },
        onDone: (finished) => {
          toast(
            finished.status === "done"
              ? `✅ Gotowe w tle: ${finished.title}`
              : `⚠ Misja w tle przerwana: ${finished.title}`,
          );
        },
      });
      const id = uid();
      setLiveId(id);
      setMessages((m) => [
        ...m,
        { id: uid(), role: "user", text, createdAt: Date.now() },
        { id, role: "assistant", text: `⚡ ${queued.reflexAck}`, tools: ["mission_queue"], createdAt: Date.now() },
      ]);
      if (store.settings.speak) void speak(queued.reflexAck, store.settings).catch(() => {});
      return;
    }

    // Komenda: Tryb Prywatny (w 100% lokalnie, offline). Tylko KRÓTKA komenda — długi wklejony
    // tekst (dokument/prompt) ze słowami offline/prywatnie/lokalnie NIE przełącza trybu (był bug).
    if (isPrivateModeCommand(text)) {
      const id0 = uid();
      setLiveId(id0);
      setMessages((m) => [...m, { id: id0, role: "assistant", text: "Szukam lokalnego modelu…", tools: ["tryb"], createdAt: Date.now() }]);
      const r = await enablePrivateMode();
      setMessages((m) => m.map((x) => (x.id === id0 ? { ...x, text: r.message } : x)));
      if (store.settings.speak) void speak(r.message, store.settings).catch(() => {});
      return;
    }

    // Komenda: przełącz tryb bez ograniczeń (działa realnie z modelem lokalnym/uncensored).
    const { on: wantOn, off: wantOff } = matchUnfilteredCommand(text);
    if (wantOn || wantOff) {
      const on = wantOn && !wantOff;
      store.setSettings({ unfilteredLocal: on });
      const r = resolveProvider();
      const localOk = !!r && (r.provider === "ollama" || isUncensored(r.model));
      const msg = !on
        ? "Przywróciłem standardowy tryb."
        : localOk
          ? "Tryb bez ograniczeń aktywny. Słucham wprost, bez zbędnych zastrzeżeń."
          : "Włączyłem tryb bez ograniczeń — ale używasz modelu w chmurze, który ma własne zasady dostawcy (tego nie zdejmę). Pełny brak granic działa tylko z modelem lokalnym (Ollama) lub Dolphin — ustaw w ⚙ → AI.";
      const id = uid();
      setLiveId(id);
      setMessages((m) => [...m, { id, role: "assistant", text: msg, tools: ["tryb"], createdAt: Date.now() }]);
      if (store.settings.speak) void speak(msg, store.settings).catch(() => {});
      return;
    }

    // Na komputerze: gdy użytkownik pyta o swój ekran, dołącz zrzut do analizy wizyjnej.
    if (
      isDesktop() &&
      !pendingImageRef.current &&
      /(m[oó]j ekran|na ekranie|zrzut ekranu|sp[oó]jrz na ekran|widzisz na ekranie|przeanalizuj ekran)/i.test(text)
    ) {
      const shot = await captureScreen();
      if (shot) pendingImageRef.current = shot;
    }
    const image = pendingImageRef.current || undefined;
    retryTextRef.current = text; // zapamiętaj do „Ponów", gdyby odpowiedź się nie udała
    const userMsg: ChatMessage = { id: uid(), role: "user", text, image, createdAt: Date.now() };
    setMessages((m) => [...m, userMsg]);
    setPendingImage(null);

    // Tryb wieloetapowy (⚡ Plan lub prefiks `plan:` / `wieloetapowo:`) działa nieblokująco w tle,
    // dzięki czemu użytkownik może normalnie pisać lub rozmawiać dalej w trakcie realizacji kroków.
    const isMultiStep =
      !image &&
      !opts?.council &&
      (Boolean(opts?.multiStep) || /^(?:plan|wieloetapowo)\s*:\s*/i.test(text));
    if (isMultiStep) {
      const cleanGoal = text.replace(/^(?:plan|wieloetapowo)\s*:\s*/i, "").trim() || text;
      const msId = uid();
      setLiveId(msId);
      setMessages((m) => [
        ...m,
        {
          id: msId,
          role: "assistant",
          text: "⚡ Układam plan wieloetapowy — zadanie działa w tle, możesz dalej pisać…",
          streamed: true,
          createdAt: Date.now(),
        },
      ]);
      const rec = startAutonomousTask(cleanGoal, {
        origin: "chat",
        onUpdate: (r: AutonomousTaskRecord) => {
          setMessages((m) =>
            m.map((x) =>
              x.id === msId
                ? { ...x, taskId: r.id, multiStepRun: r.run || x.multiStepRun }
                : x,
            ),
          );
        },
        onFinish: (r: AutonomousTaskRecord) => {
          const allTools: string[] = [];
          const steps = r.run?.steps || [];
          for (const st of steps) {
            for (const tl of st.toolsUsed) {
              if (allTools.indexOf(tl) < 0) allTools.push(tl);
            }
          }
          let fallbackText = "Zakończono plan wieloetapowy.";
          if (r.status === "PAUSED") fallbackText = "⏸ Zadanie wstrzymane — napisz lub powiedz „wznów zadanie”, aby kontynuować.";
          else if (r.status === "CANCELLED") fallbackText = "⏹ Zadanie anulowane.";
          else if (r.status === "FAILED") fallbackText = "⚠ Zadanie nie powiodło się.";
          const finalText = r.run?.finalReport || fallbackText;
          setMessages((m) =>
            m.map((x) =>
              x.id === msId
                ? {
                    ...x,
                    taskId: r.id,
                    text: finalText,
                    tools: allTools.length ? allTools : ["multi_step_engine"],
                    multiStepRun: r.run || x.multiStepRun,
                  }
                : x,
            ),
          );
          if (r.status === "COMPLETED") {
            markBrainVerifiedSuccess();
          }
          if (store.settings.speak) {
            const firstLines = finalText
              .split(/\r?\n/)
              .filter((ln) => ln.trim() && !ln.trim().startsWith("#"))
              .slice(0, 3)
              .join(" ")
              .slice(0, 320);
            if (firstLines) void speak(firstLines, store.settings).catch(() => {});
          }
        },
      });
      setMessages((m) => m.map((x) => (x.id === msId ? { ...x, taskId: rec.id } : x)));
      return;
    }

    setBusy(true);
    setOrb("thinking");
    const genToken = startGeneration(); // do bezpiecznego „Stop"
    try { genAbortRef.current?.abort(); } catch { /* ignore */ }
    const genCtrl = new AbortController();
    genAbortRef.current = genCtrl;
    let streamId = "";
    let cancelStreamFlush = () => {};

    try {

      // Okno kontekstu: czysty dialog (bez komunikatów systemowych), domyślnie ostatnie 30
      // wiadomości (lub mniej przy akcji „Skróć kontekst i ponów" bez kasowania historii czatu).
      const ctxLimit = Math.max(2, Math.min(30, opts?.historyLimit || 30));
      const baseHistory = opts?.historyLimit
        ? messagesRef.current.filter((x) => !x.text?.startsWith("⚠"))
        : messagesRef.current;
      const history = buildContext([...baseHistory, userMsg], ctxLimit);

      // Głębokie badanie (🔬): wzmocnij ostatnie polecenie dyrektywą researchu ze
      // źródłami. Używa narzędzi (web_research), więc idzie normalną ścieżką.
      if (opts?.research) {
        const last = history[history.length - 1];
        last.content =
          "Przeprowadź GŁĘBOKIE, NIEUSTĘPLIWE BADANIE tematu: wywołaj narzędzie web_research z " +
          "`exhaustive: true` (przeszukuje 5 legalnych warstw: sieć publiczną, HN/StackOverflow/GitHub, " +
          "OpenAlex/arXiv, Internet Archive/Wayback oraz legalny OSINT: crt.sh, CVE i publiczny indeks " +
          "Ahmia.fi read-only po przejściu zapory prawnej). Jeśli pierwsze wyniki są niepełne, drąż kolejnymi " +
          "zawężonymi lub angielskimi zapytaniami aż do znalezienia potwierdzonej informacji. Nie zmyślaj — " +
          "zsyntezuj wyczerpującą, uporządkowaną odpowiedź (sekcje/punkty), powołując się na źródła numerami " +
          `[1], [2]. Na końcu dodaj krótkie „W skrócie".\n\nTemat: ${text}`;
      }

      // Tryb Konsylium: na żądanie (przycisk ⚖) albo automatycznie przy złożonych
      // pytaniach, gdy włączony w ustawieniach. Obrazy, research (narzędzia) i proste
      // polecenia idą normalną ścieżką.
      // Żądania-akcje (leady, e-mail, kalendarz, dom…) NIGDY nie idą do konsylium — ono nie ma
      // narzędzi i „odmówiłoby". Takie prośby zawsze obsługuje pojedynczy mózg z toolami.
      const wantCouncil = (opts?.council || (store.settings.councilMode && isComplex(text))) && !isActionRequest(text);
      const useCouncil = !!wantCouncil && !image && !opts?.research && councilMembers(3).length >= 2;
      if (useCouncil) setCouncilStep(`⚖ Konsylium — pytam ${councilMembers(3).length} modele…`);
      let reply;
      // Batching tokenów: pierwszy token tworzy bąbel NATYCHMIAST, kolejne aktualizacje dławimy do
      // ~25 fps (40 ms). Mniej re-renderów = płynniejszy streaming na szybkich modelach (bez „szarpania").
      let pendingText = "";
      let lastFlush = 0;
      let flushTimer: ReturnType<typeof setTimeout> | null = null;
      const flushStream = () => {
        flushTimer = null;
        lastFlush = Date.now();
        if (!isCurrent(genToken)) return;
        const full = pendingText;
        if (!streamId) {
          streamId = uid();
          setLiveId(streamId);
          setMessages((m) => [...m, { id: streamId, role: "assistant", text: full, streamed: true, createdAt: Date.now() }]);
        } else {
          setMessages((m) => m.map((x) => (x.id === streamId ? { ...x, text: full } : x)));
        }
      };
      cancelStreamFlush = () => { if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; } };
      const onTok = (full: string) => {
        if (!isCurrent(genToken)) return;
        pendingText = full;
        if (Date.now() - lastFlush >= 40) { cancelStreamFlush(); flushStream(); }
        else if (!flushTimer) { flushTimer = setTimeout(flushStream, 40); }
      };
      try {
        try {
          reply = useCouncil
            ? await askCouncil(history)
            : await askJarvis(history, onTok, setCouncilStep, undefined, undefined, { signal: genCtrl.signal });
        } catch (firstErr) {
          if (!isCurrent(genToken) || genCtrl.signal.aborted) throw firstErr;
          // Pełna autonomia: zanim pokażemy błąd, automatycznie naprawiamy konfigurację
          // (wygasły Colab, martwy przypięty dostawca, pułapka freeMode/onDeviceOnly, cooldowny, Ollama)
          // i ponawiamy odpowiedź 1 raz, jeśli odzyskano działający mózg!
          setCouncilStep("🩺 Naprawiam połączenie i przełączam na działający mózg…");
          const heal = await runAutonomousZeroFrictionSetup({ tryClipboardColab: false }).catch(() => null);
          if (!isCurrent(genToken) || genCtrl.signal.aborted) throw firstErr;
          if (heal && heal.actions.length > 0 && hasUsableBrain()) {
            pendingText = "";
            if (streamId) {
              const dropId = streamId;
              streamId = "";
              setMessages((m) => m.filter((x) => x.id !== dropId));
            }
            setCouncilStep("⚡ Odzyskano mózg — ponawiam odpowiedź…");
            reply = await askJarvis(history, onTok, setCouncilStep, undefined, undefined, { signal: genCtrl.signal });
          } else {
            throw firstErr;
          }
        }
      } finally {
        setCouncilStep(null);
      }
      // Failover widoczny: gdy główny mózg nie odpowiedział i odpowiedział zapasowy — powiedz to
      // wprost (koniec strachu „API się skończyło"). Toast przy ZMIANIE stanu (nie przy każdej
      // kolejnej odpowiedzi tego samego zapasu); metadane wiadomości (via/fellBack) zostają zawsze.
      // Użytkownik kliknął Stop (albo wysłał coś nowego) — porzuć spóźnioną odpowiedź.
      if (!isCurrent(genToken)) return;
      markBrainVerifiedSuccess();
      const announceFallback = shouldAnnounceFallback(lastFallbackViaRef.current, reply);
      lastFallbackViaRef.current = reply.fellBack && reply.via ? reply.via : null;
      const notice = fallbackNotice(reply);
      if (notice && announceFallback) toast(notice);
      cancelStreamFlush(); // żaden spóźniony batch nie nadpisze finalnego tekstu
      if (streamId) {
        // Tekst już przyleciał strumieniowo — domknij tę samą wiadomość (narzędzia/cytaty/finalny tekst).
        // Jeśli finalny tekst jest pusty/„…" (rzadki przypadek tur z narzędziami) — zostaw to, co już zeszło.
        const sid = streamId;
        const finalText = reply.text && reply.text.trim() && reply.text !== "…" ? reply.text : (pendingText || reply.text);
        setMessages((m) =>
          m.map((x) =>
            x.id === sid
              ? {
                  ...x,
                  text: finalText,
                  tools: reply.tools,
                  citations: reply.citations,
                  via: reply.via,
                  model: reply.model,
                  fellBack: reply.fellBack,
                  fellBackReason: reply.fellBackReason,
                }
              : x,
          ),
        );
      } else {
        // Dostawca bez strumienia (np. konsylium/obraz) — utwórz wiadomość jak dotąd.
        const aiMsg: ChatMessage = {
          id: uid(),
          role: "assistant",
          text: reply.text,
          tools: reply.tools,
          citations: reply.citations,
          council: (reply as Partial<CouncilReply>).council,
          via: reply.via,
          model: reply.model,
          fellBack: reply.fellBack,
          fellBackReason: reply.fellBackReason,
          createdAt: Date.now(),
        };
        setLiveId(aiMsg.id);
        setMessages((m) => [...m, aiMsg]);
      }

      if (store.settings.speak) {
        setOrb("speaking");
        await speak(reply.text, store.settings);
      }
    } catch (e) {
      cancelStreamFlush();
      if (!isCurrent(genToken)) return; // zatrzymane przez użytkownika — nie pokazuj błędu
      const friendly = markBrainRuntimeFailure(e);
      const partialId = streamId;
      setMessages((m) => [
        ...(partialId ? m.filter((x) => x.id !== partialId) : m),
        { id: uid(), role: "assistant", text: `⚠ ${friendly}`, createdAt: Date.now() },
      ]);
    } finally {
      if (genAbortRef.current === genCtrl) genAbortRef.current = null;
      // Resetuj stan tylko, jeśli to wciąż ta sama generacja — inaczej Stop / nowa
      // wiadomość już ustawiły swój stan i nie wolno go nadpisać.
      if (isCurrent(genToken)) {
        setBusy(false);
        setOrb(listenerRef.current?.listening ? "listening" : "idle");
      }
      // Prewarm (Z13): po turze trzymaj model lokalny gorący na następną (opt-in, throttlowany).
      void maybePrewarm();
    }
  };

  // Zatrzymanie generowania i autonomii (STOP): przerwij in-flight HTTP, cele, pilot pulpitu, Ghost AR i głos.
  const stopGeneration = () => {
    cancelGeneration();
    stopAllGoals();
    try { genAbortRef.current?.abort(); } catch { /* ignore */ }
    genAbortRef.current = null;
    const d = desktop();
    if (d) {
      void d.pilotAbort?.().catch(() => {});
      void d.ghostHide?.("stop").catch(() => {});
      void d.monitorCommand?.({ action: "stop_all", trustedUserAction: true }).catch(() => {});
    }
    stopSpeaking();
    setCouncilStep(null);
    setStep(null);
    setBusy(false);
    setOrb(listenerRef.current?.listening ? "listening" : "idle");
    toast("⏹ Zatrzymano działanie JARVIS-a");
  };

  const handleFoveatedInspect = async () => {
    if (!isDesktop() || busy) return;
    setBusy(true);
    setOrb("thinking");
    setStep("SYMBIONT Ghost AR — badam element pod kursorem…");
    try {
      const { executeFoveatedCommand } = await import("./lib/foveatedPerception");
      const res = await executeFoveatedCommand("Co to jest pod kursorem i co mogę z tym zrobić?");
      const replyId = uid();
      setLiveId(replyId);
      setMessages((m) => [
        ...m,
        { id: uid(), role: "user", text: "🎯 Zbadaj element pod kursorem (Ghost AR)", createdAt: Date.now() },
        { id: replyId, role: "assistant", text: res.text || "Zbadano element pod kursorem.", tools: ["desktop_foveated_inspect"], createdAt: Date.now() },
      ]);
      if (store.settings.speak && res.spokenText) void speak(res.spokenText, store.settings).catch(() => {});
    } catch (e) {
      toast(`⚠ Ghost AR: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setStep(null);
      setBusy(false);
      setOrb(listenerRef.current?.listening ? "listening" : "idle");
    }
  };

  sendRef.current = handleSend;

  // Android: sprzętowy/gestowy przycisk Wstecz zamyka aktywny overlay/panel w kolejności LIFO
  // zamiast natychmiast zamykać aplikację; na ekranie głównym wymaga podwójnego naciśnięcia (2 s).
  const backHandlerRef = useRef<() => void>(() => {});
  const lastBackAtRef = useRef(0);
  backHandlerRef.current = () => {
    const state: AndroidBackState = {
      showCmd,
      hasConsent: !!pendingConsent,
      showRelicense,
      showVoice,
      showLive,
      showHud,
      showBoss,
      showNotifs,
      hasRouteScreen: !!route.screen,
      isBusy: busy,
    };
    const action = resolveBackAction(state);
    if (action !== "confirm_exit") hapticTap("light");
    if (action === "close_cmd") { setShowCmd(false); return; }
    if (action === "deny_consent") { pendingConsent?.resolve({ allow: false, remember: false }); setPendingConsent(null); return; }
    if (action === "close_relicense") { setShowRelicense(false); return; }
    if (action === "close_voice") { setShowVoice(false); return; }
    if (action === "close_live") { setShowLive(false); return; }
    if (action === "close_hud") { setShowHud(false); return; }
    if (action === "close_boss") { setShowBoss(false); return; }
    if (action === "close_notifs") { setShowNotifs(false); return; }
    if (action === "route_back") { if (canGoBack(route)) goBack(); else dispatch({ type: "close" }); return; }
    if (action === "stop_generation") { stopGeneration(); return; }
    const now = Date.now();
    if (shouldExitOnBack(lastBackAtRef.current, now)) {
      lastBackAtRef.current = 0;
      void CapApp.minimizeApp().catch(() => {});
      return;
    }
    lastBackAtRef.current = now;
    toast("Naciśnij Wstecz ponownie, aby zminimalizować JARVIS-a.");
  };
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener("backButton", () => backHandlerRef.current()).then((h) => { handle = h; }).catch(() => {});
    return () => { void handle?.remove().catch(() => {}); };
  }, []);

  // Zrzut ekranu komputera → analiza wizyjna (desktop).
  const lookAtScreen = async () => {
    const img = await captureScreen();
    if (!img) {
      setMessages((m) => [
        ...m,
        { id: uid(), role: "assistant", text: "Zrzut ekranu działa tylko w aplikacji desktopowej (Linux / Windows).", createdAt: Date.now() },
      ]);
      return;
    }
    pendingImageRef.current = img;
    handleSend("Przeanalizuj mój ekran — powiedz, co na nim widzisz i pomóż mi z tym.");
  };

  const newChat = () => {
    stopSpeaking();
    setMessages([]); // bieżąca jest już zapisana w historii
    setActiveId(uid());
    setLiveId(null);
    setPrivateChat(false); // „nowa rozmowa" wychodzi z trybu prywatnego
    setIncognitoActive(false);
  };

  const openChat = (s: ChatSession) => {
    stopSpeaking();
    setActiveId(s.id);
    setMessages(s.messages);
    setLiveId(null);
    setShowHistory(false);
    setPrivateChat(false); // otwierasz zapisaną rozmowę → tryb normalny
    setIncognitoActive(false);
  };

  // Włącz/wyłącz czat prywatny. Wejście: czysta, nietrwała rozmowa (jak „Temporary chat").
  const togglePrivateChat = () => {
    stopSpeaking();
    setMessages([]);
    setActiveId(uid());
    setLiveId(null);
    setPrivateChat((p) => {
      const next = !p;
      setIncognitoActive(next);
      toast(next
        ? "🕶 Tryb Incognito — ZERO pamięci i ZERO zapisu do historii."
        : "💾 Tryb Incognito wyłączony — wracam do normalnych, zapisywanych rozmów.");
      return next;
    });
  };

  // --- Sterowanie nasłuchem (z barge-in: nasłuch przerywa mówienie) ---
  const startListening = (wake: boolean) => {
    if (!micSupported) return;
    stopSpeaking();
    listenerRef.current?.stop();
    const listener = createListener({
      wakeWord: wake,
      onWake: () => {
        stopSpeaking();
        if (store.settings.voiceModeWake) {
          // Słowo „Jarvis" otwiera pełnoekranowy tryb głosowy (bez patrzenia).
          stopListening();
          setShowVoice(true);
          return;
        }
        setOrb("listening");
      },
      onInterim: (t) => setInterim(t),
      onFinal: (t) => {
        setInterim("");
        if (t.trim()) handleSend(t);
      },
      onError: (msg) => {
        setInterim("");
        setMicOn(false);
        setOrb("idle");
        toast(msg);
      },
      onEnd: () => {
        if (!wake) {
          setMicOn(false);
          setOrb("idle");
        }
      },
    });
    listenerRef.current = listener;
    setMicOn(true);
    setOrb(wake ? "idle" : "listening");
    // Główny mikrofon przejmuje arbitra; gdy ktoś inny (Słuchawki/Live/Szef) przejmie głos,
    // ten callback zatrzyma główny listener — koniec dwóch nasłuchów naraz.
    acquireVoice("main", () => { listenerRef.current?.stop(); listenerRef.current = null; setMicOn(false); setInterim(""); setOrb("idle"); });
    listener.start();
  };

  const stopListening = () => {
    listenerRef.current?.stop();
    listenerRef.current = null;
    setMicOn(false);
    setInterim("");
    setOrb("idle");
    releaseVoice("main");
  };

  const toggleMic = () => {
    if (!micOn && getConversationSession().active) {
      toast("🎧 Rozmowa Live jest aktywna — mikrofonem steruje teraz dock Live (Ctrl+Shift+L kończy rozmowę).");
      return;
    }
    if (micOn) {
      stopListening();
      return;
    }
    if (!readinessRef.current.isChatUnlocked) {
      toast(`🔒 ${readinessRef.current.headline}`);
      return;
    }
    startListening(settings.wakeWord);
  };

  const openLive = (view: LiveView = "full", mode?: ConversationMode) => {
    stopSpeaking();
    stopListening();
    requestLiveStart({ view, mode });
    setShowLive(true);
  };

  const endLiveSession = () => {
    endLive();
    setShowLive(false);
  };

  openLiveRef.current = openLive;
  endLiveSessionRef.current = endLiveSession;

  // Globalny skrót Ctrl+Shift+L: szybkie uruchomienie lub zakończenie Rozmowy Live w Docku.
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "L" || e.key === "l")) {
        e.preventDefault();
        if (getConversationSession().active) {
          endLiveSessionRef.current();
        } else {
          openLiveRef.current("dock");
        }
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  // Easter egg: 5 szybkich tapnięć w orb → tryb „Stark Industries".
  const tapRef = useRef<{ count: number; t: number }>({ count: 0, t: 0 });
  const onOrbTap = () => {
    const now = Date.now();
    const r = tapRef.current;
    r.count = now - r.t < 1500 ? r.count + 1 : 1;
    r.t = now;
    if (r.count >= 5) {
      r.count = 0;
      document.body.classList.toggle("stark");
      const on = document.body.classList.contains("stark");
      const text = on
        ? "Tryb Stark Industries aktywny. Wszystkie systemy do Twojej dyspozycji, Sir."
        : "Powrót do trybu standardowego.";
      const id = uid();
      setLiveId(id);
      setMessages((m) => [...m, { id, role: "assistant", text, tools: ["easter-egg"], createdAt: Date.now() }]);
      if (store.settings.speak) void speak(text, store.settings).catch(() => {});
    }
  };

  // Auto-start ciągłego nasłuchu słowa-klucza, gdy włączone w ustawieniach.
  useEffect(() => {
    if (settings.wakeWord && micSupported) {
      startListening(true);
    } else if (!settings.wakeWord && listenerRef.current) {
      stopListening();
    }
    return () => listenerRef.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.wakeWord]);

  // --- Przypomnienia: sprawdzaj co 20 s ---
  useEffect(() => {
    const tick = setInterval(() => {
      const now = Date.now();
      const due = store.data.reminders.filter((r) => !r.fired && new Date(r.at).getTime() <= now);
      if (!due.length) return;
      // Jeden zapis store na wszystkie zapalone naraz (zamiast N zapisów+renderów w pętli).
      const dueIds = new Set(due.map((r) => r.id));
      store.setData((d) => { for (const x of d.reminders) if (dueIds.has(x.id)) x.fired = true; });
      for (const r of due) {
        const text = `Przypomnienie, ${store.settings.userName}: ${r.text}.`;
        const id = uid();
        setLiveId(id);
        setMessages((m) => [...m, { id, role: "assistant", text, tools: ["reminder"], createdAt: Date.now() }]);
        if (store.settings.speak) void speak(text, store.settings).catch(() => {});
        notify("JARVIS — przypomnienie", r.text);
      }
    }, 20000);
    return () => clearInterval(tick);
  }, []);

  // Świadomie NIE prosimy o zgodę na powiadomienia przy starcie — pytamy dopiero, gdy użytkownik
  // realnie włączy minutnik/przypomnienie (ensureNotifPerms w notifications.ts). Mniej nachalnie.

  // Faza 2 — załaduj narzędzia z zaufanych serwerów MCP (jeśli skonfigurowane).
  // Graceful: serwer niedostępny/poza allowlistą → pominięty, JARVIS działa dalej.
  useEffect(() => {
    void mcpManager.loadAll().then((loaded) => {
      if (loaded.length) toast(`🔌 MCP: załadowano ${loaded.length} narzędzi z ${new Set(loaded.map((t) => t.server)).size} serwer(ów).`);
    }).catch(() => {});
  }, []);

  // --- Prewarm (Z13): rozgrzej model lokalny po powrocie do aplikacji (opt-in, throttlowany) ---
  useEffect(() => {
    const onFocus = () => { void maybePrewarm(); };
    window.addEventListener("focus", onFocus);
    void maybePrewarm(); // i raz na starcie
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // --- Poranny briefing o ustalonej porze (raz dziennie, gdy aplikacja otwarta) ---
  useEffect(() => {
    const tick = setInterval(() => {
      void (async () => {
        try {
          const st = store.settings;
          if (!st.dailyBriefing) return;
          const now = new Date();
          const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
          const todayStr = now.toISOString().slice(0, 10);
          if (localStorage.getItem("jarvis.briefing.date") === todayStr) return; // już dziś było
          if (hhmm < (st.briefingTime || "08:00")) return; // jeszcze nie pora
          localStorage.setItem("jarvis.briefing.date", todayStr);
          const text = await buildBriefing();
          const id = uid();
          setLiveId(id);
          setMessages((m) => [...m, { id, role: "assistant", text, tools: ["briefing"], createdAt: Date.now() }]);
          void notify("JARVIS — poranny raport", text.replace(/\s+/g, " ").slice(0, 140)).catch(() => {});
          if (st.speak) {
            setOrb("speaking");
            void speak(text, st).catch(() => {});
          }
        } catch {
          /* best-effort offline/storage guard */
        }
      })();
    }, 30000);
    return () => clearInterval(tick);
  }, []);

  // --- Auto-prospekting: co ~4 h (gdy włączone) JARVIS szuka nowych leadów ---
  useEffect(() => {
    const tick = setInterval(() => {
      void (async () => {
        try {
          const st = store.settings;
          // Auto-prospekting używa DARMOWEGO źródła (OpenStreetMap) — nie wymaga klucza Tavily ani niszy.
          // Wystarczy włączone + znane miasto (nisza jest opcjonalna; bez niej szukamy szeroko).
          if (!st.autoProspect || !st.prospectLocation?.trim()) return;
          const last = Number(localStorage.getItem("jarvis.prospect.ts") || 0);
          if (Date.now() - last < 4 * 3600 * 1000) return; // ~6×/dzień
          localStorage.setItem("jarvis.prospect.ts", String(Date.now()));
          const { runProspecting } = await import("./lib/prospect");
          const r = await runProspecting();
          if (r.added) {
            const id = uid();
            setLiveId(id);
            const where = [st.prospectNiche?.trim(), st.prospectLocation?.trim()].filter(Boolean).join(", ");
            setMessages((m) => [
              ...m,
              { id, role: "assistant", text: `📈 Automat sprzedaży: znalazłem ${r.added} nowych leadów${where ? ` (${where})` : ""}. Są w Pulpicie Sprzedaży (⋯ → 📈).`, tools: ["prospect"], createdAt: Date.now() },
            ]);
          }
        } catch {
          /* best-effort offline guard */
        }
      })();
    }, 60000);
    return () => clearInterval(tick);
  }, []);

  // --- Auto-sync z AI Sales OS: co N minut (gdy włączone) pobiera nowe leady ---
  useEffect(() => {
    const tick = setInterval(() => {
      void (async () => {
        try {
          const st = store.settings;
          const lastTs = Number(localStorage.getItem("jarvis.salesos.ts") || 0);
          if (!shouldAutoSyncSalesOs({ everyMin: Number(st.salesOsAutoSync) || 0, url: st.salesOsUrl, token: st.salesOsToken, lastTs })) return;
          localStorage.setItem("jarvis.salesos.ts", String(Date.now()));
          const r = await syncFromSalesOs();
          if (r.ok && r.added) {
            const id = uid();
            setLiveId(id);
            setMessages((m) => [
              ...m,
              { id, role: "assistant", text: `🔄 AI Sales OS: pobrałem ${r.added} nowych leadów do Pulpitu Sprzedaży (⋯ → 📈).`, tools: ["salesos_sync"], createdAt: Date.now() },
            ]);
          }
        } catch {
          /* best-effort offline guard */
        }
      })();
    }, 60000);
    return () => clearInterval(tick);
  }, []);

  // --- Site OS: odbieraj polecenia z pełnoekranowego edytora (natychmiastowo przez SSE + fallback 12 s) ---
  useEffect(() => {
    const run = async () => {
      try {
        const result = await processPendingSiteOsCommands();
        if (result.processed && result.message) toast(result.message);
      } catch {
        /* best-effort offline guard */
      }
    };
    void run();
    const unsubSse = subscribeSiteOsEvents(() => { void run(); });
    const tick = setInterval(() => { void run(); }, 12000);
    return () => {
      unsubSse();
      clearInterval(tick);
    };
  }, [settings.siteOsUrl, settings.siteOsToken]);

  // Wznów tylko sparowaną lokalną usługę; nie uruchamiaj tunelu ani przeglądarki.
  useEffect(() => {
    if (!settings.siteOsToken?.trim() || !settings.siteOsUrl?.trim()) return;
    const bridge = desktop();
    if (!bridge?.ensureLocalSiteOs) return;
    void bridge.ensureLocalSiteOs(settings.siteOsUrl).then((result) => {
      if (result.ok && result.started) toast("Lokalny Site OS został uruchomiony. Sprawdź połączenie w ustawieniach.");
      else if (!result.ok && !result.skipped) toast(`Site OS: ${result.error || "nie udało się uruchomić serwera"}`);
    }).catch(() => toast("Nie udało się uruchomić lokalnego Site OS."));
  }, [settings.siteOsUrl, settings.siteOsToken]);

  // Uruchom tylko skonfigurowaną lokalną Ollamę; bez zmiany modelu ani dostawcy.
  useEffect(() => {
    if (store.settings.provider !== "ollama" || !store.settings.ollamaUrl?.trim()) return;
    const bridge = desktop();
    if (!bridge?.ensureLocalOllama) return;
    void bridge.ensureLocalOllama(store.settings.ollamaUrl).then((result) => {
      if (result.ok && result.started) toast("Lokalna Ollama została uruchomiona.");
      else if (!result.ok && !result.skipped) toast(`Ollama: ${result.error || "nie udało się uruchomić serwera"}`);
    }).catch(() => toast("Nie udało się uruchomić lokalnej Ollamy."));
  }, [settings.provider, settings.ollamaUrl]);

  // Auto-wykrycie lokalnego serwera Ollama na DESKTOPIE (localhost = ten PC) — żeby nie trzeba
  // było wpisywać adresu. Tylko gdy nic nie skonfigurowano; ustawia adres (nie przejmuje providera).
  useEffect(() => {
    if (!isDesktop() || store.settings.ollamaUrl?.trim()) return;
    void findOllamaServer(["http://localhost:11434", "http://127.0.0.1:11434"]).then((r) => {
      if (r.ok && !store.settings.ollamaUrl?.trim()) {
        store.setSettings({ ollamaUrl: r.url });
        toast(`🧠 Wykryto lokalny serwer Ollama (${r.models.length} model(i)) — gotowy w ⚙ → AI.`);
        void warmNow(); // rozgrzej model, by pierwsza odpowiedź była natychmiastowa
      }
    });
  }, []);

  // Auto-aktualizacje w tle: koordynator (co 30 min + powrót sieci/widoczności + bramka bezczynności),
  // synchronizuje `availableUpdate` na pasku HUD i wstrzymuje restarty podczas rozmowy/czatu.
  useEffect(() => {
    const unsub = subscribeAutoUpdater((st) => {
      if (st.info) setAvailableUpdate(st.info);
    });
    const stop = startAutoUpdater();
    return () => {
      unsub();
      stop();
    };
  }, []);

  // Autonomiczny strażnik ImPULS Finanse | Akademia: leniwy import + cykliczna weryfikacja produkcji Oracle.
  useEffect(() => {
    if (!isDesktop()) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsub: (() => void) | null = null;
    const initTimer = setTimeout(() => {
      if (disposed) return;
      void import("./lib/impulsManager")
        .then(({ subscribeImpulsState, loadImpulsState, runImpulsGuardianPatrol }) => {
          if (disposed) return;
          const scheduleNext = () => {
            const st = loadImpulsState();
            if (disposed || !st.autonomousWatchEnabled) return;
            const intervalMs = Math.max(5, Number(st.watchIntervalMin) || 15) * 60_000;
            timer = setTimeout(async () => {
              if (disposed) return;
              try {
                const rep = await runImpulsGuardianPatrol({ createTasks: true, checkAllProducts: false });
                if (!rep.ok && rep.alerts.length) {
                  toast(`🏛 ImPULS Strażnik: ${rep.alerts[0]}`, {
                    label: "Otwórz ImPULS",
                    onClick: () => openScreen("impuls"),
                  });
                }
              } catch {
                /* nie przerywaj pętli monitorowania */
              }
              scheduleNext();
            }, intervalMs);
          };
          if (loadImpulsState().autonomousWatchEnabled) {
            void runImpulsGuardianPatrol({ createTasks: false, checkAllProducts: false }).catch(() => {});
            scheduleNext();
          }
          unsub = subscribeImpulsState(() => {
            if (timer) clearTimeout(timer);
            scheduleNext();
          });
        })
        .catch(() => {});
    }, 45_000);
    return () => {
      disposed = true;
      clearTimeout(initTimer);
      if (timer) clearTimeout(timer);
      if (unsub) unsub();
    };
  }, [openScreen]);

  useEffect(() => {
    setUpdateActivityBusy("live-overlay", Boolean(showLive));
    setUpdateActivityBusy("chat-busy", Boolean(busy));
  }, [showLive, busy]);

  // Silnik predykcyjny: po starcie (≤1×/dzień) wysuń PILNE przewidywania — JARVIS działa, zanim
  // zapytasz (zaległe zadania, terminy, follow-upy). Tylko gdy realnie jest coś pilnego.
  useEffect(() => {
    const last = Number(localStorage.getItem("jarvis.predict.ts") || 0);
    if (Date.now() - last < 24 * 60 * 60 * 1000) return;
    const t = setTimeout(() => {
      try {
        // Zapisz znacznik niezależnie od wyniku — inaczej (gdy brak pilnych) liczylibyśmy predykcje
        // przy KAŻDYM starcie zamiast raz dziennie.
        localStorage.setItem("jarvis.predict.ts", String(Date.now()));
        const d = store.data;
        const people = (d.world?.entities || []).filter((e) => e.kind === "person");
        const top = topPredictions({ tasks: d.tasks, reminders: d.reminders, calendar: d.calendar, leads: d.leads, people }, Date.now(), 3);
        const urgent = top.filter((p) => p.urgency === "high");
        if (urgent.length) toast(`🔮 ${urgent.map((p) => p.title).join(" · ")}`);
      } catch { /* pomiń */ }
    }, 12000);
    return () => clearTimeout(t);
  }, []);

  // Strażnik proaktywny: co jakiś czas (≤1×/20 min) sprawdza stan i podpowiada „Napraw", gdy coś nie gra.
  useEffect(() => {
    const tick = setInterval(async () => {
      if (!store.settings.guardianProactive) return;
      const last = Number(localStorage.getItem("jarvis.guardian.ts") || 0);
      if (Date.now() - last < 20 * 60 * 1000) return;
      localStorage.setItem("jarvis.guardian.ts", String(Date.now()));
      try {
        // Pełny skan agentowy: konkretny problem zamiast ogólnika. Bez sprawdzania aktualizacji
        // (to robi dzienny check przy starcie) — oszczędza zapytania do GitHub i limity.
        const { guardianScan } = await import("./lib/guardianAgents");
        const scan = await guardianScan({ checkUpdate: false });
        const topRec = scan.recs.find((r) => r.problem);
        // Proaktywnie zaczepiamy TYLKO przy realnym problemie (czerwony) albo wyraźnie niskiej
        // kondycji — żeby nie męczyć ostrzeżeniami o rzeczach opcjonalnych (np. brak Ollamy u
        // użytkownika korzystającego tylko z chmury).
        const hasProblem = scan.reports.some((a) => a.state === "problem");
        if (hasProblem || scan.health.score < 60) {
          // Autopilot: dyrygent sam stosuje bezpieczne naprawy; inaczej podpowiada KONKRET.
          if (store.settings.guardianAutopilot) {
            const { guardianAutoHeal } = await import("./lib/guardian");
            const did = await guardianAutoHeal();
            if (did) { toast(did); const { recordGuardianEvent } = await import("./lib/guardianHistory"); recordGuardianEvent("fix", did); }
          } else {
            // Opiekun: jeśli problem nawraca, dołóż trwałą radę proaktywnie.
            const { getGuardianHistory, recurringHint } = await import("./lib/guardianHistory");
            const hint = recurringHint(getGuardianHistory());
            toast(topRec?.problem
              ? `🛡 Strażnik: ${topRec.problem}${hint ? ` 🧠 ${hint.advice}` : " Otwórz 🛡, by naprawić."}`
              : "🛡 Strażnik: coś wymaga uwagi — otwórz 🛡.");
          }
        }
      } catch { /* sieć — pomiń */ }
    }, 60000);
    return () => clearInterval(tick);
  }, []);

  // Status sieci dla wskaźnika HUD.
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // Słuchawki BT podłączone → zaproponuj/otwórz tryb głosowy (obsługa bez patrzenia).
  useEffect(() => {
    const stop = watchHeadset(() => {
      toast("🎧 Słuchawki podłączone — Tryb Słuchawki gotowy");
      acquireVoice("headset"); // przejmij głos → arbiter zatrzyma główny mikrofon (koniec dwóch nasłuchów)
      setShowVoice(true);
    });
    const offVoice = (window as any).jarvisDesktop?.onVoiceMode?.(() => setShowVoice((v: boolean) => !v));
    const offAutoLive = (window as any).jarvisDesktop?.onOpenLiveAutonomous?.((payload: { model?: string; provider?: string }) => {
      unlockFullOwnerAutonomy();
      store.setSettings({
        provider: (payload?.provider as any) || "nvidia",
        model: payload?.model || "nvidia/nemotron-3-ultra-550b-a55b",
        speak: true,
        liveVoiceEngine: "loop",
        liveVoiceBargeIn: true,
        colabTtsVoice: "pl-PL-MarekNeural",
      });
      toast("🎙 JARVIS Live Autonomous: Nemotron 3 Ultra 550B + Głos Marek PL");
      openLiveRef.current("full", "live");
    });
    let offSentinel: (() => void) | undefined;
    let disposed = false;
    const offTelegram = desktop()?.onTelegramIncoming?.((payload) => {
      const chatId = String(payload?.chatId || "");
      if (!chatId) return;
      if (payload.type === "boardroom") {
        const topic = String(payload.topic || "Nowy pomysł biznesowy").trim();
        void import("./lib/omni/boardroomDebate")
          .then(({ runBoardroomDebate }) => runBoardroomDebate({ topic, useLiveAi: true }))
          .then((sess) => {
            const reply = [
              `🏛 RADA NADZORCZA: ${sess.topic}`,
              ...sess.turns.map((t) => `${t.name}: ${t.text}`),
              `WERDYKT: ${sess.finalVerdict}`,
              `PYTANIE: ${sess.socraticQuestion}`,
            ].join("\n\n");
            void desktop()?.telegramReply?.({ chatId, text: reply });
          })
          .catch(() => {
            void desktop()?.telegramReply?.({ chatId, text: "Nie udało się wygenerować debaty Rady Nadzorczej." });
          });
        return;
      }
      const q = String(payload.text || "").trim();
      if (!q) return;
      void import("./lib/unifiedLlmGateway")
        .then(({ executeWithUnifiedGateway }) =>
          executeWithUnifiedGateway({
            system: "Jesteś JARVIS — osobisty asystent odpowiadający zwięźle i konkretnie po polsku na wiadomość z prywatnego Telegrama właściciela.",
            history: [{ role: "user", content: q }],
            task: "B_chat",
            fastAuxiliary: true,
          }),
        )
        .then((res) => {
          void desktop()?.telegramReply?.({ chatId, text: res.reply?.text || "Gotowe." });
        })
        .catch(() => {
          void desktop()?.telegramReply?.({ chatId, text: "Chwilowy problem z połączeniem do mózgu AI — spróbuj za chwilę." });
        });
    });
    void import("./lib/desktopWakeWord")
      .then(({ configureDesktopWakeHandlers }) => {
        configureDesktopWakeHandlers({
          isExternallyPaused: () => Boolean(showVoiceRef.current),
          onTrigger: ({ remainder }) => {
            if (remainder && remainder.length >= 3) {
              toast(`👂 „Hej Jarvis”: ${remainder.slice(0, 60)}`);
              sendRef.current(remainder);
            } else {
              toast("👂 Słucham!");
              openLiveRef.current("full", "live");
            }
          },
        });
      })
      .catch(() => {});
    const offWhisper = desktop()?.onWhisperCommand?.((payload) => {
      const act = String(payload?.action || "ask");
      const pr = String(payload?.prompt || "").trim();
      const clip = String(payload?.clipboardText || "").trim();
      if (act === "live") {
        openLiveRef.current("full", "live");
        return;
      }
      if (act === "remember_forever") {
        const txt = pr || clip;
        if (!txt) {
          toast("Wpisz treść do zapamiętania na zawsze w Pływającym Szeptcie.");
          return;
        }
        const saved = rememberForever("", txt);
        void desktop()?.liveMemorySync?.({ action: "remember_forever", text: saved.value }).catch(() => {});
        toast(`🔒 Zapamiętane na zawsze: ${saved.key}`);
        return;
      }
      if (act === "forget_memory") {
        const q = pr || clip;
        if (!q) {
          toast("Wpisz temat do zapomnienia.");
          return;
        }
        const res = forgetMemoryByQuery(q);
        void desktop()?.liveMemorySync?.({ action: "forget", query: q }).catch(() => {});
        toast(res.totalRemoved > 0 ? `🧹 Usunięto z pamięci: ${res.totalRemoved}` : `Nie znaleziono wpisów dla „${q}”.`);
        return;
      }
      if (act === "cloud_backup") {
        toast("☁ Wysyłam nieśmiertelną kopię JARVIS 7.0 do chmury…");
        void desktop()?.cloudBackupNow?.({ reason: "hud" })
          .then((st) => toast(st?.ok ? `☁ ${st.summary || "Kopia zapisana w chmurze!"}` : `⚠ Kopia w chmurze: ${st?.error || "błąd"}`))
          .catch(() => toast("⚠ Nie udało się wysłać kopii w chmurze."));
        return;
      }
      if (act === "undo_last") {
        void runTool("sovereign_undo_last", { action: "undo" })
          .then((msg) => toast(msg.slice(0, 120)))
          .catch(() => toast("Brak akcji do cofnięcia."));
        return;
      }
      if (act === "grace_cancel") {
        const n = cancelGraceWindow();
        toast(n > 0 ? "🛑 Zatrzymano akcję w Oknie Łaski." : "Brak aktywnych akcji w Oknie Łaski.");
        return;
      }
      if (act === "nervous_heal") {
        void desktop()?.nervousHeal?.({ reason: "hud", trimRam: true })
          .then((st) => {
            const avail = st?.ram?.availableMb ?? "?";
            toast(`↻ Połączenia odświeżone · RAM wolny: ${avail} MB`);
          })
          .catch(() => toast("Nie udało się odświeżyć połączeń."));
        return;
      }
      if (act === "sleep_cycle") {
        void import("./lib/sleepCompute")
          .then(({ runHypocampusSleepCycle }) => runHypocampusSleepCycle())
          .then((rep) => toast(`🌙 Sen zakończony · odruchy: ${rep.compiledReflexesCount ?? 0}`))
          .catch(() => toast("Nie udało się uruchomić cyklu snu."));
        return;
      }
      if (act === "boardroom") {
        const topic = pr || clip.slice(0, 220) || "Nowy kurs AI i automatyzacji po 299 zł";
        toast(`🏛 Rada Nadzorcza z Pływającego Szeptu: ${topic.slice(0, 60)}`);
        void import("./lib/omni/boardroomDebate")
          .then(({ runBoardroomDebate, playBoardroomDebateAudio }) =>
            runBoardroomDebate({ topic, useLiveAi: true }).then((sess) => {
              void playBoardroomDebateAudio(sess).catch(() => {});
            }),
          )
          .catch(() => {});
        return;
      }
      if (act === "fix_error") {
        const combined = clip
          ? `${pr || "Zdiagnozuj ten błąd lub kod i podaj gotową, krótką poprawkę:"}\n\n\`\`\`\n${clip.slice(0, 1400)}\n\`\`\``
          : pr || "Pomóż mi zdiagnozować ostatni problem w systemie.";
        sendRef.current(combined);
        return;
      }
      const query = pr && clip ? `${pr}\n\nKontekst ze schowka:\n${clip.slice(0, 1000)}` : pr || clip;
      if (query) sendRef.current(query);
    });
    const offDownloadsGuardian = desktop()?.onDownloadsGuardianEvent?.((ev) => {
      if (!ev || !ev.name) return;
      const idxBadge = ev.indexed ? " · zindeksowano w FTS5 ✓" : "";
      toast(`📥 Nowy plik (${ev.label || "plik"}): ${ev.name}${idxBadge}`);
    });
    const offOmniAbort = (window as any).jarvisDesktop?.onOmniAbort?.(() => {
      cancelGraceWindow();
      void import("./lib/omniPilot").then(({ abortOmniPilot }) => abortOmniPilot()).catch(() => {});
      stopSpeaking();
      toast("⏹ OMNI-PILOT i Okno Łaski zatrzymane awaryjnie (Ctrl+Alt+X)");
    });
    const offNervous = desktop()?.onNervousStatus?.((st) => {
      if (st?.ram?.level === "tight" || st?.ram?.level === "critical") {
        clearMemoryAuxCache();
      }
    });
    if (isDesktop()) {
      void import("./lib/omniSentinel").then(({ subscribeSentinelAlerts }) => {
        if (disposed) return;
        offSentinel = subscribeSentinelAlerts((hit) => {
          toast(`👁 Strażnik: ${hit.label}`);
          const id = uid();
          setMessages((m) => [
            ...m,
            {
              id,
              role: "assistant",
              text: `👁 **Strażnik Ekranu znalazł:** **${hit.label}** (${hit.x}, ${hit.y})\n${hit.question}\n*(Powiedz np. „kliknij to”, „wskaż to”, „szukaj dalej” albo „zatrzymaj strażnika” — możesz też normalnie rozmawiać dalej.)*`,
              tools: ["omni_sentinel"],
              createdAt: Date.now(),
            },
          ]);
          if (store.settings.speak) void speak(hit.question, store.settings).catch(() => {});
        });
      }).catch(() => {});
    }
    return () => {
      disposed = true;
      stop();
      offVoice?.();
      offAutoLive?.();
      offTelegram?.();
      offWhisper?.();
      offDownloadsGuardian?.();
      offOmniAbort?.();
      offNervous?.();
      offSentinel?.();
    };
  }, []);

  // Proaktywny schowek (desktop, opt-in): skopiowany tekst → dyskretna propozycja.
  useEffect(() => {
    if (!isDesktop() || !settings.clipboardWatch) return;
    const stop = watchClipboard((text) => setClipSuggest(text));
    return () => stop?.();
  }, [settings.clipboardWatch]);

  if (licensed === null) return <div className="onboard"><div className="onboard-orb" /></div>;
  if (!licensed) {
    return (
      <ScreenBoundary name="Licencja">
        <LicenseGate onActivated={() => { setLicensed(true); checkActivation().then((r) => setLicInfo(r)); }} />
      </ScreenBoundary>
    );
  }
  if (locked) {
    return (
      <ScreenBoundary name="Blokada">
        <LockScreen onUnlock={() => setLocked(false)} />
      </ScreenBoundary>
    );
  }
  if (keysLocked) {
    return (
      <ScreenBoundary name="Sejf kluczy">
        <UnlockKeys onDone={() => setKeysLocked(false)} />
      </ScreenBoundary>
    );
  }
  if (onboarding)
    return (
      <Suspense fallback={<div className="onboard"><div className="onboard-orb" /></div>}>
        <Onboarding
          onDone={() => {
            setOnboarding(false);
            if (resolveProvider()) setShowSettings(false); // klucz dodany w kreatorze
          }}
        />
      </Suspense>
    );

  // Świeże domknięcia dla akcji ⌘K (po zdefiniowaniu handlerów).
  actionsRef.current = {
    boss: () => { stopSpeaking(); stopListening(); setShowBoss(true); },
    exportmd: () => {
      const msgs = messagesRef.current;
      if (!msgs.length) { toast("Brak rozmowy do eksportu"); return; }
      copyWithToast(conversationToMarkdown(msgs.map((m) => ({ role: m.role, text: m.text }))), "Rozmowa skopiowana (Markdown) ✓");
    },
    voicemode: () => { stopSpeaking(); stopListening(); setShowVoice(true); },
    live: () => openLive("full"),
    newchat: newChat,
    private: togglePrivateChat,
    mic: toggleMic,
    "forge-probe-free": () => {
      void omniInvoke<ProbeFreeProvidersResult>("quota.probeFreeProviders", {}).then((res) => {
        if (res.ok && res.result) {
          const verified = (res.result.results || []).filter((r) => r.status === "ACTIVE_VERIFIED").length;
          toast(`Probe Free API: ${verified}/${(res.result.results || []).length} ACTIVE_VERIFIED (${res.rttMs} ms)`);
        } else {
          toast(res.error || "Probe Free API wymaga działającego Omni Bridge.");
        }
      });
    },
    "forge-shadow-review": () => {
      setDraft("forge", "evolutionTab", "shadow");
      openScreen("forge");
    },
    "tactical-density-toggle": () => {
      const next = toggleTacticalDensity();
      toast(`Gęstość Studio: ${next.density === "compact" ? "Compact Tactical" : "Expanded Studio"}`);
    },
    "tactical-zen-toggle": () => {
      const next = toggleZenStage();
      toast(next.zenStage ? "Włączono tryb Zen Stage" : "Wyłączono tryb Zen Stage");
    },
    "layout-focus": () => applyLayoutPreset("focus"),
    "layout-standard": () => applyLayoutPreset("standard"),
    "layout-operator": () => applyLayoutPreset("operator"),
    "layout-mission": () => applyLayoutPreset("mission"),
    "layout-research": () => applyLayoutPreset("research"),
    "layout-developer": () => applyLayoutPreset("developer"),
    "toggle-right-inspector": () => setRightPanelOpen(!layout.rightOpen),
    "toggle-bottom-panel": () => setBottomPanelOpen(!layout.bottomOpen),
    "open-personalization": () => dispatch({ type: "open", screen: "settings", ctx: { tab: "interface", anchor: "set-adaptive-ui" } satisfies SettingsRouteContext }),
    "open-help": () => setHelpModuleId(route.screen || "chat"),
    ...Object.fromEntries(PRESETS.map((p) => [p.id, () => { setShowCmd(false); sendRef.current(p.text); }])),
  };

  // Spokojny ekran główny: nad czatem najwyżej JEDNA karta „Teraz" (priorytet: zgoda → decyzja → sugestia).
  // Nie pokazujemy naraz decyzji i tipa; reszta sygnałów żyje w Powiadomieniach.
  const nowCard = pickNowCard({ consent: !!pendingConsent, decision: !!decision, suggestion: !!(tip && store.settings.tips !== false) });

  const activeGoalsCount = getActiveGoalIds().length;
  const railStats = {
    openTasks: (store.data.tasks || []).filter((t) => !t.done).length,
    projects: (store.data.projects || []).length,
    leads: (store.data.leads || []).filter((l) => l.status !== "lost").length,
    memory: (store.data.memory || []).filter((m) => !m.invalid_at).length,
    colabOnline: colabStatus.state === "online",
    hasBrain: hasUsableBrain(),
    activeGoals: activeGoalsCount,
  };

  return (
    <div className={`app horizon-shell${messages.length ? " chatting" : ""}${settings.interfaceMode === "modern" ? " interface-modern" : ""}${splitOpen ? " has-split" : ""}${railCollapsed ? " rail-collapsed" : ""}${zenMode ? " is-zen-mode" : ""}`}>
      {booting && (
        <Suspense fallback={null}>
          <Boot onDone={() => setBooting(false)} />
        </Suspense>
      )}
      {liveUpgradeNotice && (
        <div className="jarvis-live-upgrade-pill" role="status" data-testid="jarvis-live-upgrade-pill">
          <span>✨ Forge dodał do JARVIS: <strong>{liveUpgradeNotice.title}</strong> (<code>{liveUpgradeNotice.sha}</code>)</span>
          <button
            type="button"
            className="jarvis-live-upgrade-btn"
            onClick={() => {
              try { sessionStorage.setItem("jarvis.liveSyncReloadedSha", liveUpgradeNotice.sha); } catch { /* ignore */ }
              window.location.reload();
            }}
          >
            Załaduj teraz ↻
          </button>
          <button
            type="button"
            className="jarvis-live-upgrade-close"
            aria-label="Zamknij powiadomienie o aktualizacji"
            onClick={() => setLiveUpgradeNotice(null)}
          >
            ×
          </button>
        </div>
      )}
      {zenMode && (
        <button
          type="button"
          className="acc-zen-exit"
          onClick={toggleZenMode}
          title="Wyjdź z trybu Zen (Ctrl+Shift+Z)"
          data-testid="zen-exit-btn"
        >
          <span>✕ Wyjdź z Zen (Ctrl+Shift+Z)</span>
        </button>
      )}
      {!zenMode && (layout.leftMode !== "hidden" ? (
        <>
          <CommandRail
            collapsed={railCollapsed}
            onToggleCollapse={toggleRailCollapsed}
            activeScreen={route.screen}
            splitOpen={splitOpen}
            splitTab={splitTab}
            simpleMode={simpleUiMode}
            onToggleSimpleMode={toggleSimpleUiMode}
            onToggleSplit={toggleSplit}
            onFocusChat={() => {
              dispatch({ type: "close" });
              setSplitOpen(false);
            }}
            onOpenLive={() => openLive("full")}
            onOpenScreen={(id) => {
              void openModuleSmart(id, {
                fallbackInCurrentWindow: () => openScreen(id),
              });
            }}
            onOpenInNewWindow={(id) => {
              void openModuleWindowOnPc(id).then((r) => {
                if (!r.ok) openScreen(id);
                else toast(r.reused ? `Aktywowano okno: ${id}` : `Otwarto w osobnym oknie: ${id}`);
              });
            }}
            onOpenWindowManager={() => setShowWindowManager(true)}
            openWindowModules={openWindowModules}
            onOpenMore={() => setShowMore(true)}
            onOpenSettings={() => setShowSettings(true)}
            onOpenGuardian={() => setShowGuardian(true)}
            onOpenHelp={(id) => setHelpModuleId(id)}
            onOpenPersonalization={() =>
              dispatch({
                type: "open",
                screen: "settings",
                ctx: { tab: "interface", anchor: "set-adaptive-ui" } satisfies SettingsRouteContext,
              })
            }
            onFoveatedInspect={isDesktop() ? () => { void handleFoveatedInspect(); } : undefined}
            stats={railStats}
          />
          {!railCollapsed && (
            <ResizeSplitter
              orientation="vertical"
              label="Zmień szerokość lewego menu nawigacji"
              currentValue={layout.leftWidth}
              minValue={LAYOUT_LIMITS.leftMin}
              maxValue={LAYOUT_LIMITS.leftMax}
              testId="left-rail-splitter"
              onDeltaResize={(delta) => setLeftMenuWidth(layout.leftWidth + delta)}
              onReset={() => setLeftMenuWidth(244, false)}
            />
          )}
        </>
      ) : (
        <button
          type="button"
          className="acc-edge-reveal is-left"
          onClick={() => setLeftMenuMode("expanded")}
          title="Pokaż lewe menu nawigacji (Ctrl+Shift+B)"
          aria-label="Pokaż lewe menu"
          data-testid="reveal-left-rail-btn"
        >
          <ChevronRight size={14} />
          <span>Menu</span>
        </button>
      ))}

      <div className="acc-workspace-col">
        <div className="acc-cmd-strip" role="toolbar" aria-label="Sterowanie przestrzenią roboczą">
          <div className="acc-strip-group" aria-label="Presety układu">
            <span className="acc-strip-kicker">UKŁAD:</span>
            {LAYOUT_PRESETS.filter((p) => p.id !== "custom").map((p) => (
              <button
                key={p.id}
                type="button"
                className={`acc-preset-pill${layout.preset === p.id ? " is-active" : ""}`}
                onClick={() => {
                  applyLayoutPreset(p.id);
                  toast(`Układ: ${p.shortLabel}`);
                }}
                title={`${p.description} (${p.shortcut})`}
                data-testid={`preset-btn-${p.id}`}
              >
                {p.shortLabel}
              </button>
            ))}
            {layout.preset === "custom" && (
              <span className="acc-preset-pill is-active" data-testid="preset-badge-custom">Custom</span>
            )}
          </div>

          <div className="acc-strip-group" aria-label="Panele i pomoc">
            <button
              type="button"
              className={`acc-pill-btn${splitOpen ? " is-active" : ""}`}
              onClick={() => toggleSplit()}
              title="Włącz / wyłącz wielopanelowy Split-View (Ctrl+\)"
              data-testid="strip-split-btn"
            >
              <Columns3 size={13} aria-hidden="true" />
              <span>Split-View</span>
            </button>
            <button
              type="button"
              className={`acc-pill-btn${layout.rightOpen ? " is-active" : ""}`}
              onClick={() => setRightPanelOpen(!layout.rightOpen)}
              title="Pokaż / ukryj Prawy Panel Kontekstowy (Ctrl+Shift+I)"
              data-testid="strip-right-panel-btn"
            >
              <PanelRight size={13} aria-hidden="true" />
              <span>{layout.rightOpen ? "Ukryj prawy" : "Prawy panel"}</span>
            </button>
            <button
              type="button"
              className={`acc-pill-btn${layout.bottomOpen ? " is-active" : ""}`}
              onClick={() => setBottomPanelOpen(!layout.bottomOpen)}
              title="Pokaż / ukryj Dolny Panel Roboczy (Ctrl+J)"
              data-testid="strip-bottom-panel-btn"
            >
              <PanelBottom size={13} aria-hidden="true" />
              <span>Dolny panel</span>
            </button>
            <button
              type="button"
              className="acc-pill-btn"
              onClick={() =>
                dispatch({
                  type: "open",
                  screen: "settings",
                  ctx: { tab: "interface", anchor: "set-adaptive-ui" } satisfies SettingsRouteContext,
                })
              }
              title="Personalizacja układu, profili i modułów"
              data-testid="strip-personalize-btn"
            >
              <Sliders size={13} aria-hidden="true" />
              <span>Personalizacja</span>
            </button>
            <button
              type="button"
              className="acc-pill-btn is-theme-cycle"
              onClick={() => {
                const cur = store.settings.theme || "default";
                const next = cur === "nexus" ? "default" : cur === "default" ? "light" : "nexus";
                store.setSettings({ theme: next });
                toast(
                  next === "nexus"
                    ? "💎 Klimat: Szafir & Złoto"
                    : next === "light"
                      ? "☀ Klimat: Daylight Studio"
                      : "🌑 Klimat: Obsidian Dark",
                );
              }}
              title="Przełącz klimat wizualny (Szafir & Złoto / Obsidian / Daylight)"
              data-testid="strip-theme-cycle-btn"
            >
              <span aria-hidden="true">
                {(store.settings.theme || "default") === "nexus"
                  ? "💎"
                  : (store.settings.theme || "default") === "light"
                    ? "☀"
                    : "🌑"}
              </span>
              <span>
                {(store.settings.theme || "default") === "nexus"
                  ? "Szafir"
                  : (store.settings.theme || "default") === "light"
                    ? "Daylight"
                    : "Obsidian"}
              </span>
            </button>
            <button
              type="button"
              className="acc-pill-btn"
              onClick={toggleZenMode}
              title="Tryb Sovereign Zen — czysty ekran samej rozmowy (Ctrl+Shift+Z)"
              data-testid="strip-zen-btn"
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Zen</span>
            </button>
            {isDesktop() && (
              <button
                type="button"
                className="acc-pill-btn"
                onClick={() => { void desktop()?.whisperHudToggle?.(); }}
                title="Globalny Pływający Szept nad każdą aplikacją (Ctrl+Shift+Spacja / Alt+Spacja)"
                data-testid="strip-whisper-btn"
              >
                <span>Szept</span>
              </button>
            )}
            <button
              type="button"
              className={`acc-pill-btn${openWindowModules.length > 0 ? " is-active" : ""}`}
              onClick={() => setShowWindowManager(true)}
              title="Menedżer otwartych okien modułów JARVIS"
              data-testid="strip-windows-btn"
            >
              <Columns3 size={13} aria-hidden="true" />
              <span>Okna ({openWindows.length})</span>
            </button>
            <button
              type="button"
              className="acc-pill-btn is-wow"
              onClick={() => {
                setShowcaseAutoStart(false);
                openScreen("showcase");
              }}
              title="Live Director — 5-Aktowy Pokaz Możliwości WOW dla zaproszonego gościa"
              data-testid="strip-wow-showcase-btn"
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Pokaz WOW</span>
            </button>
            <button
              type="button"
              className="acc-pill-btn"
              onClick={() => setHelpModuleId(route.screen || "chat")}
              title="Jak używać narzędzi JARVIS? (F1)"
              data-testid="strip-help-btn"
            >
              <HelpCircle size={13} aria-hidden="true" />
              <span>Jak używać?</span>
            </button>
          </div>
        </div>

        {layout.prefs.showQuickActionsBar && layout.preset !== "focus" && layout.nav.quickActionIds.length > 0 && (
          <div className="acc-quick-actions" role="toolbar" aria-label="Pasek szybkich akcji" data-testid="quick-actions-bar">
            {layout.nav.quickActionIds.map((qaId) => {
              const qa = QUICK_ACTION_CATALOG.find((x) => x.id === qaId);
              if (!qa) return null;
              return (
                <button
                  key={qa.id}
                  type="button"
                  className="acc-qa-chip"
                  data-testid={`qa-${qa.id}`}
                  onClick={() => {
                    if (qa.kind === "split") toggleSplit(qa.target as SplitTab);
                    else if (qa.kind === "screen") openScreen(qa.target);
                    else if (qa.target === "live") openLive("full");
                    else if (qa.target === "guardian") setShowGuardian(true);
                    else if (qa.target === "foveated" && isDesktop()) void handleFoveatedInspect();
                  }}
                >
                  {qa.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="acc-stage-row">
          <div
            className={`horizon-main${layout.centerMaxWidth === "full" || splitOpen || layout.rightOpen ? " is-fluid" : ""}`}
            style={
              splitOpen
                ? { flex: `${layout.split.mainRatio} 1 0%`, maxWidth: "none", margin: 0 }
                : layout.centerMaxWidth === "full"
                  ? undefined
                  : { maxWidth: `${layout.centerMaxWidth}px` }
            }
          >
      {clipColabCode && (
        <div className="colab-clip-banner" role="region" aria-label="Wykryto kod Google Colab w schowku">
          <div>
            <strong>🚀 Wykryto gotowy serwer Google Colab GPU w schowku!</strong>
            <span className="muted" style={{ fontSize: 12 }}>Kliknij raz — JARVIS sam sprawdzi GPU i się połączy.</span>
          </div>
          <div className="row-btns">
            <button
              type="button"
              className="btn primary"
              disabled={colabBusy}
              style={{ width: "auto", marginTop: 0, padding: "8px 12px", fontSize: 13 }}
              onClick={() => void handleAutonomousColabConnect(clipColabCode, "schowek 1 klik")}
            >
              {colabBusy ? "⏳ Łączę…" : "⚡ Połącz 1 kliknięciem"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "auto", marginTop: 0, padding: "8px 10px", fontSize: 13 }}
              onClick={() => {
                dismissClipboardColabSuggestion(clipColabCode);
                setClipColabCode("");
              }}
              aria-label="Zamknij baner Colab"
            >
              ✕
            </button>
          </div>
        </div>
      )}
      {clipSuggest && !extractColabPairingUrl(clipSuggest) && (
        <div className="clip-widget">
          <p>📋 {clipSuggest.slice(0, 120)}</p>
          <div className="row-btns">
            <button
              className="btn primary"
              style={{ flex: 1, marginTop: 0, padding: "8px 10px", fontSize: 13 }}
              onClick={() => {
                const t = clipSuggest;
                setClipSuggest("");
                const isUrl = /^https?:\/\/\S+$/i.test(t.trim());
                sendRef.current(
                  isUrl
                    ? `Przeanalizuj ten link i powiedz mi, co w nim jest najważniejsze: ${t.trim()}`
                    : `Przeanalizuj tekst, który właśnie skopiowałem, i zaproponuj, co mogę z nim zrobić:\n\n${t}`,
                );
              }}
            >
              🔍 Przeanalizuj
            </button>
            <button className="btn" style={{ width: "auto", marginTop: 0, padding: "8px 10px", fontSize: 13 }} onClick={() => setClipSuggest("")}>
              ✕
            </button>
          </div>
        </div>
      )}
      {(() => {
        const brainSummary = describeActiveBrain(online, colabStatus, settings);
        const proj = store.data.projects.find((x) => x.id === settings.activeProjectId);
        const isColabBooting =
          colabAutoState.phase === "checking" ||
          colabAutoState.phase === "authenticating" ||
          colabAutoState.phase === "allocating_gpu" ||
          colabAutoState.phase === "booting_server" ||
          colabAutoState.phase === "waiting_tunnel" ||
          colabAutoState.phase === "connecting";
        const isModalWaking = modalStatus.state === "waking";
        const pillClass =
          brainSummary.isColab && brainSummary.dot === "ok"
            ? "brain-status-pill is-colab-ok"
            : brainSummary.isColab && brainSummary.dot === "off"
              ? "brain-status-pill is-colab-off"
              : "brain-status-pill";
        const gpuPolicy = getCloudGpuWakePolicy(settings);
        const hasCloudGpuConfigured =
          isColabConfigured(settings) ||
          (isModalServerlessUrl(settings.modalUrl) && Boolean(primaryKey("modal")));
        const gpuPolicyShort =
          gpuPolicy === "manual" ? "GPU: Ręcznie" : gpuPolicy === "heavy_only" ? "GPU: Ciężkie" : "GPU: Auto";
        return (
          <>
            <div className="topbar">
              <div className="brand">
                <span className="brand-wordmark">{brand()}</span>
                <button
                  type="button"
                  className={pillClass}
                  onClick={() => {
                    const next = !showBrainPopover;
                    setShowBrainPopover(next);
                    if (next && isColabConfigured()) {
                      void checkActiveColabHealth(5000);
                      void fetchColabModelCatalog(4500).then(setColabCatalog);
                    }
                  }}
                  title={`${brainSummary.statusLabel} — kliknij, aby wybrać model lub ustawić politykę GPU`}
                  aria-expanded={showBrainPopover}
                  aria-label={`Aktywny mózg: ${brainSummary.shortText}`}
                >
                  <span className={`brand-dot ${isColabBooting || isModalWaking ? "warn" : brainSummary.dot === "ok" ? "" : brainSummary.dot}`} />
                  <span className="brain-status-pill-text">
                    {modelSwitchBusy
                      ? `⏳ ${modelSwitchBusy}…`
                      : isModalWaking
                        ? `⏳ Modal ${modalStatus.pct || 20}%`
                        : isColabBooting
                          ? `⏳ Colab ${colabAutoState.pct || 10}%`
                          : `${brainSummary.shortText}${brainSummary.uncensored ? " 🔓" : ""}${brainSummary.isColab && colabStatus.state === "online" ? ` · ⚡ CU ${colabUsage.remainingPoolCu ?? "?"}` : ""}`}
                    {proj ? ` · ${proj.name}` : ""}
                  </span>
                  {hasCloudGpuConfigured && !isColabBooting && !isModalWaking && (
                    <span className={`gpu-policy-pill is-${gpuPolicy}`}>{gpuPolicyShort}</span>
                  )}
                  <span className="brain-status-caret" aria-hidden="true">▾</span>
                </button>
                <button
                  type="button"
                  className="autopilot-status-badge"
                  data-testid="autopilot-status-badge"
                  onClick={() => setShowBrainPopover((v) => !v)}
                  title={autopilotBadge.text}
                  aria-label={autopilotBadge.text}
                >
                  {autopilotBadge.text}
                </button>
                <button
                  type="button"
                  className="autopilot-status-badge"
                  data-testid="live-brain-telemetry-pill"
                  onClick={() => openScreen("showcase")}
                  title={`Slot ${brainTelemetry.keySlotLabel} · TTFT ${brainTelemetry.ttftMs ?? "—"} ms · Colab ${brainTelemetry.colabState}`}
                >
                  {brainTelemetry.chaosActive
                    ? "⚡ CHAOS FAILOVER"
                    : `Slot ${brainTelemetry.keySlotLabel}${brainTelemetry.ttftMs !== null ? ` · ${brainTelemetry.ttftMs} ms` : ""}`}
                </button>
              </div>
              <div className="spacer" />
              {(busy || activeGoalsCount > 0) && (
                <button
                  type="button"
                  className="topbar-stop-btn"
                  onClick={stopGeneration}
                  title="Awaryjny STOP — natychmiast zatrzymaj generowanie, głos, cele i sterowanie"
                  aria-label="Zatrzymaj działanie JARVIS-a"
                >
                  <Square size={12} fill="currentColor" strokeWidth={2} />
                  <span>STOP</span>
                </button>
              )}
              <button
                type="button"
                className={`topbar-update-btn${availableUpdate?.newer && availableUpdate.assetAvailable ? " has-update" : ""}`}
                onClick={() => setShowUpdate(true)}
                title={
                  availableUpdate?.newer && availableUpdate.assetAvailable
                    ? `Nowa wersja JARVISA (${buildLocalTime(availableUpdate.latest) || availableUpdate.latest}) — kliknij, aby zaktualizować`
                    : "Centrum Aktualizacji (Ubuntu .AppImage/.deb · Windows .exe · Android .apk)"
                }
                aria-label="Aktualizuj JARVIS"
              >
                <Download size={15} strokeWidth={2} />
                <span className="topbar-update-label">Aktualizuj</span>
                {availableUpdate?.newer && availableUpdate.assetAvailable && (
                  <span className="topbar-update-dot" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className={`icon-btn topbar-galaxy-btn${splitOpen ? " active" : ""}`}
                aria-disabled={!readinessSnap.isChatUnlocked || undefined}
                style={!readinessSnap.isChatUnlocked ? { opacity: 0.42 } : undefined}
                onClick={() => {
                  const g = evaluateFeatureGate("galaxy", { brainStage: readinessSnap.stage });
                  if (g.locked) { toast(g.reason); return; }
                  toggleSplit("galaxy");
                }}
                title={!readinessSnap.isChatUnlocked ? readinessSnap.headline : "Galaktyka 3D & Split-View (Ctrl+\\)"}
                aria-label="Galaktyka 3D i przestrzeń robocza"
                aria-pressed={splitOpen}
              >
                <Orbit size={17} strokeWidth={1.85} className="topbar-mobile-only" />
                <PanelRight size={17} strokeWidth={1.85} className="topbar-desktop-only" />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowGuardian(true)}
                title="Diagnoza i naprawa (Strażnik JARVISA)"
                aria-label="Diagnoza i naprawa"
              >
                <ShieldCheck size={17} strokeWidth={1.85} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-disabled={!readinessSnap.isChatUnlocked || undefined}
                style={!readinessSnap.isChatUnlocked ? { opacity: 0.42 } : undefined}
                onClick={() => {
                  const g = evaluateFeatureGate("live", { brainStage: readinessSnap.stage });
                  if (g.locked) { toast(g.reason); return; }
                  openLive("full");
                }}
                title={!readinessSnap.isChatUnlocked ? readinessSnap.headline : "Rozmowa na żywo"}
                aria-label="Rozmowa na żywo"
              >
                <Phone size={17} strokeWidth={1.85} />
              </button>
              {messages.length > 0 && (
                <button type="button" className="icon-btn" onClick={newChat} title="Nowa rozmowa" aria-label="Nowa rozmowa">
                  <Plus size={18} strokeWidth={2} />
                </button>
              )}
              {privateChat && (
                <button
                  type="button"
                  className="icon-btn active"
                  onClick={togglePrivateChat}
                  title="Czat prywatny WŁĄCZONY — kliknij, by wyłączyć"
                  aria-label="Czat prywatny"
                  aria-pressed={privateChat}
                >
                  <EyeOff size={17} strokeWidth={1.85} />
                </button>
              )}
              {(() => {
                const n = notifySummary().total;
                return (
                  <button type="button" className="icon-btn" style={{ position: "relative" }} onClick={() => setShowNotifs(true)} title="Powiadomienia" aria-label="Powiadomienia">
                    <Bell size={17} strokeWidth={1.85} />
                    {n > 0 && (
                      <span className="notif-badge" style={{ position: "absolute", top: -2, right: -2, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 9, background: "var(--danger)", color: "#fff", fontSize: 10, lineHeight: "16px", textAlign: "center", fontWeight: 700, boxSizing: "border-box" }}>
                        {n > 99 ? "99+" : n}
                      </span>
                    )}
                  </button>
                );
              })()}
              <button type="button" className="icon-btn" onClick={() => setShowMore(true)} title="Centrum — wszystkie funkcje" aria-label="Centrum funkcji">
                <LayoutGrid size={17} strokeWidth={1.85} />
              </button>
              <button type="button" className="icon-btn" onClick={() => setShowSettings(true)} title="Ustawienia" aria-label="Ustawienia">
                <Settings size={17} strokeWidth={1.85} />
              </button>
            </div>
            {(isModalWaking || isColabBooting) && (
              <div
                role="status"
                aria-live="polite"
                onClick={() => setShowBrainPopover(true)}
                style={{
                  cursor: "pointer",
                  padding: "6px 12px",
                  background: isModalWaking ? "rgba(250, 204, 21, 0.11)" : "rgba(14, 165, 233, 0.12)",
                  borderBottom: isModalWaking
                    ? "1px solid rgba(250, 204, 21, 0.3)"
                    : "1px solid rgba(56, 189, 248, 0.28)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 11.5, color: isModalWaking ? "#fef08a" : "#bae6fd" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {isModalWaking ? (
                      <>
                        ⚡ <b>Modal 72B w tle ({modalStatus.pct || 20}%)</b> · {modalStatus.message || "Budzę serwer — możesz wyjść z apki"}
                      </>
                    ) : (
                      <>
                        🚀 <b>Colab GPU w tle ({colabAutoState.pct || 10}%)</b> · {colabAutoState.message || "Ładuję serwer…"}
                      </>
                    )}
                  </span>
                  <span style={{ flexShrink: 0, fontSize: 10.5, color: "#7dd3fc" }}>Szczegóły ▾</span>
                </div>
                <div style={{ width: "100%", height: 3, borderRadius: 99, background: "rgba(148,163,184,0.2)", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${Math.max(8, Math.min(100, isModalWaking ? (modalStatus.pct || 20) : (colabAutoState.pct || 10)))}%`,
                      height: "100%",
                      background: "linear-gradient(90deg, #38bdf8, #22c55e)",
                      transition: "width 0.35s ease",
                    }}
                  />
                </div>
              </div>
            )}
            {showBrainPopover && (
              <>
                <div className="brain-popover-backdrop" onClick={() => setShowBrainPopover(false)} />
                <div className="brain-popover" role="dialog" aria-label="Centrum sterowania mózgiem AI i Google Colab GPU">
                  <div className="brain-popover-head">
                    <div className="brain-popover-title">
                      <span className={`brand-dot ${brainSummary.dot === "ok" ? "" : brainSummary.dot}`} />
                      <span>{brainSummary.providerBadge}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28, fontSize: 13 }}
                        disabled={liveRefreshBusy}
                        onClick={async () => {
                          setLiveRefreshBusy(true);
                          await probeAllConfiguredModelsLive(3000);
                          if (isColabConfigured()) void fetchColabModelCatalog(4500).then(setColabCatalog);
                          setLiveRefreshBusy(false);
                        }}
                        title={`Odśwież status modeli teraz (${formatFreshnessAge(liveModels.updatedAt || colabStatus.checkedAt)})`}
                        aria-label="Odśwież status modeli na żywo"
                      >
                        {liveRefreshBusy ? "⏳" : "🔄"}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28, fontSize: 13 }}
                        onClick={() => setShowBrainPopover(false)}
                        aria-label="Zamknij status mózgu"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  {/* ① 🎯 TERAZ ODPOWIADA + 1-KLIK USTAWIENIE I STAN MODELI */}
                  <div
                    className="journal-card"
                    style={{
                      padding: "9px 11px",
                      marginBottom: 8,
                      borderLeft: `3px solid ${brainSummary.dot === "ok" ? "var(--ok,#22c55e)" : brainSummary.dot === "warn" ? "var(--gold)" : "#ef4444"}`,
                    }}
                  >
                    <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 2 }}>
                      🎯 Teraz odpowiada ({formatFreshnessAge(liveModels.updatedAt || colabStatus.checkedAt)}):
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, wordBreak: "break-word" }}>
                      {brainSummary.statusLabel} · {brainSummary.modelFull}
                      {brainSummary.uncensored ? " 🔓" : ""}
                    </div>
                    {brainSummary.isColab && colabStatus.gpu && (
                      <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                        {colabStatus.gpu}
                        {colabStatus.vramUsedGb != null && colabStatus.vramGb != null
                          ? ` · VRAM ${colabStatus.vramUsedGb}/${colabStatus.vramGb} GB`
                          : colabStatus.vramGb
                            ? ` · ${colabStatus.vramGb} GB VRAM`
                            : ""}
                        {colabStatus.tokensPerSec != null && colabStatus.tokensPerSec > 0 ? ` · ${colabStatus.tokensPerSec} tok/s` : ""}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn primary"
                        style={{ flex: "1 1 135px", marginTop: 0, minHeight: 44, padding: "6px 10px", fontSize: 11.5 }}
                        disabled={liveRefreshBusy}
                        onClick={async () => {
                          setLiveRefreshBusy(true);
                          toast("✨ Sprawdzam wszystkie modele i ustawiam najlepszy działający…");
                          try {
                            const res = await selectBestWorkingBrainOneClick();
                            toast(res.summary);
                          } finally {
                            setLiveRefreshBusy(false);
                          }
                        }}
                      >
                        {liveRefreshBusy ? "⏳ Sprawdzam…" : "✨ Ustaw najlepszy (1 klik)"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ width: "auto", marginTop: 0, minHeight: 44, padding: "6px 10px", fontSize: 11.5 }}
                        disabled={liveRefreshBusy}
                        onClick={async () => {
                          setLiveRefreshBusy(true);
                          try {
                            const snap = await probeAllConfiguredModelsLive(4500, { deepCloudCheck: true });
                            const okN = snap.items.filter((x) => x.state === "online" || x.state === "sleeping").length;
                            const bad = snap.items.filter((x) => x.state === "error" || x.state === "offline");
                            toast(
                              bad.length
                                ? `🩺 Działa: ${okN}/${snap.items.length}. Błędy: ${bad.map((b) => `${b.label}`).join(", ")}`
                                : `🩺 Wszystkie modele gotowe (${okN}/${snap.items.length})!`,
                            );
                          } finally {
                            setLiveRefreshBusy(false);
                          }
                        }}
                      >
                        🩺 Sprawdź stan
                      </button>
                    </div>
                    {liveModels.items.length > 0 && (
                      <div style={{ display: "grid", gap: 3, marginTop: 8, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
                        {liveModels.items.map((it) => {
                          const dot =
                            it.state === "online"
                              ? "🟢"
                              : it.state === "sleeping"
                                ? "💤"
                                : it.state === "ready"
                                  ? "🔵"
                                  : it.state === "checking"
                                    ? "🟡"
                                    : "🔴";
                          return (
                            <div key={it.id} style={{ display: "flex", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {dot} <b>{it.label}</b>{it.model ? ` · ${it.model}` : ""}
                              </span>
                              <span
                                className="muted"
                                style={{
                                  flexShrink: 0,
                                  color: it.state === "error" ? "var(--danger, #ff6b6b)" : undefined,
                                }}
                              >
                                {it.latencyMs ? `${it.latencyMs} ms` : it.state === "sleeping" ? "śpi ($0)" : it.state === "error" ? "błąd" : it.state}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 🖐 Polityka uruchamiania Colab / Modal GPU (koniec niechcianego autostartu!) */}
                  <div className="brain-section-label">⚡ Polityka uruchamiania Colab / Modal GPU</div>
                  <div className="gpu-policy-seg" role="group" aria-label="Polityka uruchamiania GPU w chmurze">
                    <button
                      type="button"
                      className={`gpu-policy-btn ${gpuPolicy === "manual" ? "active" : ""}`}
                      onClick={() => {
                        setCloudGpuWakePolicy("manual");
                        toast("🖐 GPU ustawione na RĘCZNIE — Colab i Modal nie odpalą się same przy starcie.");
                      }}
                      title="Colab i Modal startują wyłącznie wtedy, gdy sam je uruchomisz"
                    >
                      🖐 Ręcznie ($0)
                    </button>
                    <button
                      type="button"
                      className={`gpu-policy-btn ${gpuPolicy === "heavy_only" ? "active" : ""}`}
                      onClick={() => {
                        setCloudGpuWakePolicy("heavy_only");
                        toast("🧠 GPU na ciężkie zadania — proste pytania obsługuje szybkie AI bez budzenia GPU.");
                      }}
                      title="GPU nie odpala się przy starcie; może obudzić się przy ciężkich zadaniach"
                    >
                      🧠 Ciężkie
                    </button>
                    <button
                      type="button"
                      className={`gpu-policy-btn ${gpuPolicy === "auto" ? "active" : ""}`}
                      onClick={() => {
                        setCloudGpuWakePolicy("auto");
                        toast("⚡ GPU w trybie Auto — wybudza się automatycznie w tle.");
                      }}
                      title="Automatyczne budzenie Colab / Modal w tle"
                    >
                      ⚡ Auto
                    </button>
                  </div>

                  {/* 🧠 Wybierz model, który ma odpowiadać — pogrupowane wg przeznaczenia */}
                  {(() => {
                    const quickModels = listReadyQuickModels();
                    const groups = [
                      {
                        key: "auto",
                        title: "✨ Auto & Szybkie na co dzień",
                        items: quickModels.filter((q) => q.category === "auto" || q.category === "fast" || !q.category),
                      },
                      {
                        key: "reasoning",
                        title: "🧠 Głębokie rozumowanie i Kod",
                        items: quickModels.filter((q) => q.category === "reasoning"),
                      },
                      {
                        key: "local",
                        title: "🏠 Lokalne (Ollama / Offline 0 zł)",
                        items: quickModels.filter((q) => q.category === "local"),
                      },
                      {
                        key: "gpu",
                        title: `🚀 GPU w chmurze (${gpuPolicy === "manual" ? "na żądanie" : gpuPolicy === "heavy_only" ? "ciężkie" : "auto"})`,
                        items: quickModels.filter((q) => q.category === "gpu"),
                      },
                    ].filter((g) => g.items.length > 0);
                    return (
                      <div className="brain-cat-groups" style={{ marginBottom: 8 }}>
                        {groups.map((grp) => (
                          <div key={grp.key} className="brain-cat-group">
                            <div className="brain-cat-label">{grp.title}</div>
                            <div className="brain-model-chips">
                              {grp.items.map((q) => (
                                <button
                                  key={q.id}
                                  type="button"
                                  className={`brain-model-chip ${q.active ? "active" : ""}`}
                                  style={{ minHeight: 40, padding: "5px 10px" }}
                                  title={q.subtitle}
                                  onClick={() => {
                                    toast(applyQuickModelChoice(q, { wakeGpu: q.kind === "modal" }));
                                    if (q.kind === "colab") void fetchColabModelCatalog(4500).then(setColabCatalog);
                                    void probeAllConfiguredModelsLive(2800);
                                  }}
                                >
                                  <span>{q.active ? "✓ " : ""}{q.badge} {q.label}</span>
                                  {q.metaTag && <span className="brain-chip-tag">{q.metaTag}</span>}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                        {hasCloudGpuConfigured && (
                          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                            {isModalServerlessUrl(settings.modalUrl) && modalStatus.state !== "online" && (
                              <button
                                type="button"
                                className="btn"
                                style={{ flex: 1, marginTop: 0, minHeight: 36, fontSize: 11.5 }}
                                onClick={() => {
                                  void startModalWakeInBackground();
                                  toast("⚡ Uruchamiam Modal GPU ręcznie na Twoje żądanie…");
                                }}
                              >
                                ▶ Uruchom Modal GPU teraz
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 🚀 Wybór modelu na żywo na podpiętym Google Colab GPU (hot-swap bez restartu!) */}
                  {brainSummary.isColab && colabStatus.state === "online" && colabCatalog.length > 0 && (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                        <div className="brain-section-label" style={{ margin: "4px 0" }}>
                          🚀 Zmień model na GPU Colab{modelSwitchBusy ? ` — ładuję ${modelSwitchBusy}…` : ""}
                        </div>
                        <button
                          type="button"
                          className={`brain-model-chip ${colabUncensoredOnly ? "active" : ""}`}
                          style={{ padding: "3px 8px", fontSize: 10.5 }}
                          onClick={() => setColabUncensoredOnly((v) => !v)}
                        >
                          🔓 Bez cenzury
                        </button>
                      </div>
                      <div className="brain-model-chips" style={{ marginBottom: 8 }}>
                        {colabCatalog
                          .filter((m) => (!colabUncensoredOnly ? true : m.uncensored))
                          .map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              className={`brain-model-chip ${m.active ? "active" : ""}`}
                              disabled={!m.fits || Boolean(modelSwitchBusy)}
                              title={`${m.tagline} (~${m.estVramGb} GB VRAM)${m.vision ? " · 👁 obsługuje zdjęcia i zrzuty ekranu" : ""}${m.fits ? "" : " — wymaga mocniejszego GPU (np. A100)"}`}
                              onClick={async () => {
                                if (m.active || !m.fits) return;
                                setModelSwitchBusy(m.label);
                                toast(`⏳ Ładuję ${m.label} na GPU Google Colab (~30 s)…`);
                                const res = await switchColabModelLive(m.id);
                                setModelSwitchBusy("");
                                toast(res.message);
                                if (res.ok) {
                                  void fetchColabModelCatalog(4500).then(setColabCatalog);
                                  void probeAllConfiguredModelsLive(2800);
                                }
                              }}
                            >
                              {m.active ? "✓ " : ""}{m.badge} {m.label}{m.vision ? " 👁" : ""}{m.uncensored ? " 🔓" : ""}{m.fits ? "" : " 🔒"}
                            </button>
                          ))}
                      </div>
                    </>
                  )}

                  {/* ② ⚡ BEZKLUCZOWE PAROWANIE I WBUDOWANE AI (zero ręcznego wpisywania API!) */}
                  {!readinessSnap.isChatUnlocked && (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={popoverKeyBusy}
                      style={{ width: "100%", marginTop: 0, marginBottom: 8, minHeight: 46, padding: "8px 12px", fontSize: 12.5, fontWeight: 700 }}
                      onClick={async () => {
                        setPopoverKeyBusy(true);
                        try {
                          const r = await activateBuiltInAiOneClick();
                          toast(r.message);
                          if (r.ok) {
                            setShowBrainPopover(false);
                            void probeAllConfiguredModelsLive(2800);
                          }
                        } finally {
                          setPopoverKeyBusy(false);
                        }
                      }}
                    >
                      {popoverKeyBusy ? "⏳ Uruchamiam i sprawdzam…" : "⚡ Włącz wbudowane AI (1 klik · bez kluczy)"}
                    </button>
                  )}
                  <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                    <button
                      type="button"
                      className="btn"
                      style={{ flex: 1, marginTop: 0, minHeight: 42, padding: "6px 10px", fontSize: 11.5 }}
                      onClick={() => {
                        setShowBrainPopover(false);
                        setShowUbuntuQr(true);
                      }}
                    >
                      📷 Sparuj kodem QR
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={popoverKeyBusy}
                      onClick={async () => {
                        try {
                          const txt = await navigator.clipboard?.readText?.();
                          if (!txt?.trim()) {
                            toast("ℹ Schowek jest pusty — użyj kodu QR lub wbudowanego AI.");
                            return;
                          }
                          await handlePopoverQuickConnect(txt.trim());
                        } catch {
                          toast("ℹ Brak dostępu do schowka — użyj kodu QR.");
                        }
                      }}
                      style={{ flex: 1, marginTop: 0, minHeight: 42, padding: "6px 10px", fontSize: 11.5 }}
                    >
                      📋 Połącz ze schowka
                    </button>
                  </div>
                  <details style={{ marginBottom: 8 }}>
                    <summary className="muted" style={{ cursor: "pointer", fontSize: 11, padding: "2px 0" }}>
                      🔧 Zaawansowane parowanie ręczne ▾
                    </summary>
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <input
                        type="text"
                        value={popoverKeyInput}
                        onChange={(e) => setPopoverKeyInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handlePopoverQuickConnect();
                        }}
                        placeholder="Link jarvis-ubuntu://, jarvis-modal:// lub adres serwera"
                        spellCheck={false}
                        style={{ flex: 1, minWidth: 0, minHeight: 40, fontSize: 12, padding: "6px 10px", borderRadius: 8 }}
                      />
                      <button
                        type="button"
                        className="btn primary"
                        disabled={popoverKeyBusy || !popoverKeyInput.trim()}
                        onClick={() => void handlePopoverQuickConnect()}
                        style={{ width: "auto", marginTop: 0, minHeight: 40, padding: "6px 12px", fontSize: 12 }}
                      >
                        {popoverKeyBusy ? "⏳…" : "Połącz"}
                      </button>
                    </div>
                  </details>

                  {/* ⚡ 1-klik pełna autonomia telefonu od A do Z (SMS, telefon, aplikacje, nawigacja bez ciągłego pytania) */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "8px 10px",
                      marginBottom: 8,
                      borderRadius: 10,
                      border: (store.settings.autonomyProfile === "UNRESTRICTED" || store.settings.autonomyProfile === "FULL") && !store.settings.requireConsentAlways
                        ? "1px solid rgba(34, 197, 94, 0.55)"
                        : "1px solid var(--line)",
                      background: (store.settings.autonomyProfile === "UNRESTRICTED" || store.settings.autonomyProfile === "FULL") && !store.settings.requireConsentAlways
                        ? "rgba(34, 197, 94, 0.1)"
                        : "rgba(255,255,255,0.03)",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        {store.settings.autonomyProfile === "UNRESTRICTED" ? "🔓 Pełne uprawnienia (MAX)" : "⚡ Rób sam od A do Z"}
                      </div>
                      <div className="muted" style={{ fontSize: 10.5, lineHeight: 1.25 }}>
                        {store.settings.autonomyProfile === "UNRESTRICTED" && !store.settings.requireConsentAlways
                          ? "Wszystko bez klikania Akceptuj (tylko hasła zablokowane)"
                          : store.settings.autonomyProfile === "FULL" && !store.settings.requireConsentAlways
                            ? "SMS, telefon, apki i nawigacja bez pytań"
                            : "Włącz pełne uprawnienia bez klikania Akceptuj"}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={(store.settings.autonomyProfile === "UNRESTRICTED" || store.settings.autonomyProfile === "FULL") && !store.settings.requireConsentAlways ? "btn primary" : "btn"}
                      style={{
                        width: "auto",
                        marginTop: 0,
                        minHeight: 40,
                        padding: "6px 12px",
                        fontSize: 11.5,
                        flexShrink: 0,
                      }}
                      onClick={() => {
                        const isMax = store.settings.autonomyProfile === "UNRESTRICTED" && !store.settings.requireConsentAlways;
                        if (isMax) {
                          store.setSettings({ autonomyProfile: "STANDARD" });
                          toast("🔒 Tryb Standard — JARVIS zapyta przed wrażliwymi akcjami.");
                        } else {
                          store.setSettings({ autonomyProfile: "UNRESTRICTED", bossFullAccess: true, requireConsentAlways: false });
                          toast("🔓 Pełne uprawnienia właściciela WŁĄCZONE — JARVIS działa bez klikania Akceptuj (hasła nadal chronione)!");
                        }
                      }}
                    >
                      {(store.settings.autonomyProfile === "UNRESTRICTED" || store.settings.autonomyProfile === "FULL") && !store.settings.requireConsentAlways ? "✓ WŁ" : "Włącz"}
                    </button>
                  </div>

                  {/* ⚡ Wbudowany sterownik GPU w chmurze: Modal 72B (domyślny) lub Google Colab GPU */}
                  <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                    <button
                      type="button"
                      className={`brain-model-chip ${popoverGpuTab === "modal" ? "active" : ""}`}
                      style={{ flex: 1, minHeight: 44, justifyContent: "center", fontSize: 11.5 }}
                      onClick={() => setPopoverGpuTab("modal")}
                    >
                      {popoverGpuTab === "modal" ? "✓ " : ""}⚡ Modal 72B
                    </button>
                    <button
                      type="button"
                      className={`brain-model-chip ${popoverGpuTab === "colab" ? "active" : ""}`}
                      style={{ flex: 1, minHeight: 44, justifyContent: "center", fontSize: 11.5 }}
                      onClick={() => setPopoverGpuTab("colab")}
                    >
                      {popoverGpuTab === "colab" ? "✓ " : ""}🚀 Colab GPU
                    </button>
                  </div>
                  <Suspense fallback={null}>
                    <div style={{ marginBottom: 8 }}>
                      {popoverGpuTab === "colab" ? (
                        <ColabAutoControlCard
                          compact
                          onClosePanel={() => setShowBrainPopover(false)}
                          onConnected={() => {
                            void fetchColabModelCatalog(4500).then(setColabCatalog);
                            void probeAllConfiguredModelsLive(2800);
                          }}
                        />
                      ) : (
                        <ModalControlCard
                          compact
                          onClosePanel={() => setShowBrainPopover(false)}
                          onConnected={() => {
                            void probeAllConfiguredModelsLive(2800);
                          }}
                        />
                      )}
                    </div>
                  </Suspense>

                  {/* ③ ⚙ WIĘCEJ: Saldo CU, Status wszystkich modeli, Styl głosu i narzędzia zaawansowane */}
                  <details style={{ marginTop: 4 }}>
                    <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600, color: "var(--cyan)", padding: "4px 0" }}>
                      ⚙ Więcej: Saldo CU ({colabUsage.remainingPoolCu ?? "nieznane"}), Styl głosu, Narzędzia i QR
                    </summary>

                    {/* ⚡ Saldo Google Colab CU (zawsze pod ręką + synchronizacja 1 klikiem + Smart CU-Saver) */}
                    {(() => {
                      const remPct = colabUsage.balanceSource === "configured_budget" && colabUsage.config.totalPoolCu > 0 && colabUsage.remainingPoolCu !== null
                        ? Math.max(0, Math.min(100, Math.round((colabUsage.remainingPoolCu / colabUsage.config.totalPoolCu) * 100)))
                        : 0;
                      const barColor =
                        colabUsage.balanceSource === "cli_real"
                          ? (colabUsage.envelopes?.realAccountBalance.stale ? "var(--gold)" : "var(--ok,#22c55e)")
                          : colabUsage.balanceSource !== "configured_budget"
                            ? "var(--muted)"
                            : remPct <= 10
                              ? "var(--danger,#ff6b6b)"
                              : remPct <= 25
                                ? "var(--gold)"
                                : "var(--ok,#22c55e)";
                      const rate = colabStatus.cuRatePerHour || colabUsage.activeRateCuPerHour;
                      const hrsLeft = colabUsage.remainingPoolCu !== null && rate > 0 ? Math.round((colabUsage.remainingPoolCu / rate) * 10) / 10 : colabUsage.activeGpuHoursLeft;
                      const idleStopMin = colabStatus.idleStopMin ?? colabUsage.config.idleShutdownMinutes ?? 20;
                      const idleWarn =
                        brainSummary.isColab &&
                        colabStatus.state === "online" &&
                        colabStatus.idleMin != null &&
                        idleStopMin > 0 &&
                        colabStatus.idleMin >= Math.max(5, idleStopMin - 5);
                      const balanceHeading =
                        colabUsage.balanceSource === "cli_real"
                          ? (colabUsage.envelopes?.realAccountBalance.stale ? "Saldo konta CLI (nieświeże):" : "Rzeczywiste saldo (CLI):")
                          : colabUsage.balanceSource === "manual"
                            ? "Saldo wpisane ręcznie:"
                            : colabUsage.balanceSource === "configured_budget"
                              ? "Pozostały lokalny budżet:"
                              : "Saldo konta nieznane:";
                      return (
                        <div className="journal-card" style={{ padding: "9px 11px", marginTop: 8, marginBottom: 6 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, fontSize: 12 }}>
                            <span style={{ whiteSpace: "nowrap" }}>
                              ⚡ <b>{balanceHeading}</b>{" "}
                              <b className="num-tab" style={{ color: barColor }}>{colabUsage.remainingPoolCu ?? "—"} CU</b>
                            </span>
                            <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "nowrap" }}>
                              <button
                                type="button"
                                className={`brain-model-chip ${colabUsage.config.smartCuSaver ? "active" : ""}`}
                                style={{ padding: "3px 8px", fontSize: 10.5, whiteSpace: "nowrap" }}
                                title="Proste, krótkie pytania kieruj na 0-CU refleks/lokalny; kod, obrazy, bez cenzury i trudne na Colab GPU"
                                onClick={() => {
                                  const next = !colabUsage.config.smartCuSaver;
                                  setColabBudgetConfig({ smartCuSaver: next });
                                  toast(next ? "🌿 Smart CU-Saver WŁ — proste pytania nie palą CU!" : "⚡ Smart CU-Saver WYŁ — wszystko leci na Colab GPU.");
                                }}
                              >
                                🌿 CU-Saver {colabUsage.config.smartCuSaver ? "WŁ" : "WYŁ"}
                              </button>
                              <button
                                type="button"
                                className="brain-model-chip"
                                style={{ padding: "3px 8px", fontSize: 10.5, whiteSpace: "nowrap" }}
                                onClick={() => {
                                  setEditingBalance((v) => !v);
                                  setBalanceDraft(String(colabUsage.remainingPoolCu ?? ""));
                                }}
                              >
                                {editingBalance ? "Anuluj" : "✏ Saldo"}
                              </button>
                            </div>
                          </div>
                          <div style={{ height: 5, borderRadius: 4, background: "var(--surface-2)", overflow: "hidden", margin: "5px 0" }}>
                            <div style={{ height: "100%", width: `${remPct}%`, background: barColor }} />
                          </div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {hrsLeft != null && rate > 0 ? <>Zapas ~<b>{hrsLeft} h</b> (stawka szacunkowa {rate} CU/h)</> : <>Zapas godzin nieznany — saldo konta: <code>colab usage</code></>} · Dziś: <b>{colabUsage.todayCu} CU{colabUsage.usageMeasurement === "estimated" || colabUsage.usageMeasurement === "mixed" ? " (est.)" : colabUsage.usageMeasurement === "unknown" ? " (nieznane)" : ""}</b>
                            {colabStatus.cuSpent != null ? ` · Sesja: ${colabStatus.cuMeasurement === "measured" ? "" : "~"}${colabStatus.cuSpent} CU ${colabStatus.cuMeasurement === "estimated" ? "(szac.)" : ""}` : " · Saldo i zużycie CU: nieznane"}
                            {idleStopMin > 0 ? ` · Auto-Idle: ${idleStopMin} min` : ""}
                          </div>
                          {idleWarn && (
                            <div style={{ marginTop: 5, fontSize: 11, color: "var(--gold)" }}>
                              ⏱ Colab bezczynny od <b>{colabStatus.idleMin} min</b> (auto-stop przy {idleStopMin} min) — kliknij <b>⏹ Zatrzymaj</b> powyżej.
                            </div>
                          )}
                          {editingBalance && (
                            <div style={{ display: "flex", gap: 5, marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
                              <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={balanceDraft}
                                onChange={(e) => setBalanceDraft(e.target.value)}
                                placeholder="Wpisz saldo odczytane w Colab / colab usage"
                                style={{ width: 95, padding: "4px 6px", fontSize: 12 }}
                              />
                              <button
                                type="button"
                                className="btn primary"
                                style={{ width: "auto", marginTop: 0, padding: "4px 9px", fontSize: 11 }}
                                onClick={() => {
                                  const val = Number(balanceDraft.replace(",", "."));
                                  if (!Number.isFinite(val) || val < 0) {
                                    toast("⚠ Podaj poprawną liczbę CU.");
                                    return;
                                  }
                                  setActualColabBalance(val);
                                  setEditingBalance(false);
                                  toast(`Zapisano ręczne saldo Colab: ${val.toFixed(2)} CU`);
                                }}
                              >
                                Zapisz
                              </button>
                              <button
                                type="button"
                                className="brain-model-chip"
                                style={{ padding: "3px 6px", fontSize: 10.5 }}
                                onClick={() => {
                                  setColabBudgetConfig({ totalPoolCu: 0, monthlyLimitCu: 0 });
                                  setEditingBalance(false);
                                  toast("Saldo Colab ustawiono na nieznane.");
                                }}
                              >
                                Saldo nieznane
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* 📡 Status wszystkich skonfigurowanych modeli na żywo */}
                    {liveModels.items.length > 0 && (
                      <>
                        <div className="brain-section-label">📡 Status wszystkich modeli na żywo</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 6 }}>
                          {liveModels.items.slice(0, 6).map((item) => {
                            const isOptionalLocalLive =
                              item.id === "live" && item.state === "offline" && !settings.liveVoiceToken?.trim();
                            const dotCol =
                              item.state === "online"
                                ? "#22c55e"
                                : item.state === "ready"
                                  ? "#38bdf8"
                                  : item.state === "checking"
                                    ? "#f59e0b"
                                    : isOptionalLocalLive
                                      ? "#64748b"
                                      : "#ef4444";
                            return (
                              <div
                                key={item.id}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 6,
                                  fontSize: 11.5,
                                  padding: "3px 6px",
                                  borderRadius: 7,
                                  background: "rgba(255,255,255,0.03)",
                                }}
                              >
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: dotCol, flexShrink: 0 }} />
                                  <b>{item.label}</b>
                                  {item.model ? <span className="muted">· {item.model}{item.uncensored ? " 🔓" : ""}</span> : null}
                                </span>
                                <span className="muted" style={{ flexShrink: 0, fontSize: 10.5 }}>
                                  {item.latencyMs != null
                                    ? `${item.latencyMs} ms`
                                    : isOptionalLocalLive
                                      ? "Opcjonalny (PC)"
                                      : item.detail || item.state}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {/* 🗣 1-klik Styl rozmowy + Głos */}
                    <div className="brain-section-label">🗣 Styl rozmowy & Głos</div>
                    <div className="brain-model-chips" style={{ marginBottom: 8 }}>
                      {LIVE_PERSONA_LIST.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={`brain-model-chip ${(settings.liveVoicePersona || "natural") === p.id ? "active" : ""}`}
                          title={p.tagline}
                          onClick={() => {
                            store.setSettings({ liveVoicePersona: p.id });
                            toast(`${p.badge} Styl rozmowy: ${p.label}`);
                          }}
                        >
                          {p.badge} {p.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`brain-model-chip ${settings.speak ? "active" : ""}`}
                        onClick={() => {
                          const next = !settings.speak;
                          store.setSettings({ speak: next });
                          toast(next ? "🔊 Głos włączony" : "🔇 Głos wyciszony");
                        }}
                      >
                        {settings.speak ? "🔊 Głos WŁ" : "🔇 Głos WYŁ"}
                      </button>
                    </div>

                    <div className="brain-popover-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={colabBusy}
                        onClick={() => void handleConnectColabFromClipboard()}
                      >
                        {colabBusy ? "⏳ Łączę…" : "⚡ Połącz Colab (schowek)"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setShowBrainPopover(false);
                          openLive("full");
                        }}
                      >
                        ☎ Rozmowa na żywo
                      </button>
                      {brainSummary.isColab && colabStatus.imageGenReady && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            setShowBrainPopover(false);
                            setShowStudio(true);
                          }}
                        >
                          🎨 Obrazy (Colab 0 zł)
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setShowBrainPopover(false);
                          openScreen("costs");
                        }}
                      >
                        📊 Statystyki & Limity CU
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setShowBrainPopover(false);
                          setShowModelWarehouse(true);
                        }}
                      >
                        💾 Magazyn Drive (L4/A100)
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setShowBrainPopover(false);
                          setShowGuardian(true);
                        }}
                      >
                        🩺 Napraw / Profile 1-klik
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setShowBrainPopover(false);
                          setShowUbuntuQr(true);
                        }}
                      >
                        📱 Telefon ↔ Ubuntu (QR)
                      </button>
                      <a
                        className="btn"
                        href={COLAB_NOTEBOOK_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        ↗ Otwórz Colab
                      </a>
                      {brainSummary.isColab ? (
                        <>
                          <button
                            type="button"
                            className="btn"
                            style={{ borderColor: "rgba(239,68,68,0.45)", color: "#fca5a5" }}
                            onClick={async () => {
                              const out = await stopActiveColabRuntime();
                              setColabCatalog([]);
                              setShowBrainPopover(false);
                              toast(out.message);
                            }}
                          >
                            ⏹ Zatrzymaj Colab
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={async () => {
                              await disconnectColab();
                              setColabCatalog([]);
                              setShowBrainPopover(false);
                              toast("🔌 Odłączono Google Colab GPU.");
                            }}
                          >
                            🔌 Odłącz Colab
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            setShowBrainPopover(false);
                            dispatch({
                              type: "open",
                              screen: "settings",
                              ctx: { tab: "ai", anchor: "set-colab-brain" } satisfies SettingsRouteContext,
                            });
                          }}
                        >
                          ⚙ Ustawienia Mózgu
                        </button>
                      )}
                    </div>
                  </details>
                </div>
              </>
            )}
          </>
        );
      })()}

      {(() => {
        const flags = statusFlags();
        if (!flags.length) return null;
        const open = (id: string) => {
          if (id === "decisions") setShowSales(true);
          else if (id === "review") setShowCards(true);
          else setShowPanels(true);
          toast(flags.find((f) => f.id === id)?.detail || "");
        };
        return (
          <div className="status-deck">
            {flags.map((f) => (
              <button key={f.id} className={`status-flag ${f.severity}`} onClick={() => open(f.id)} title={f.detail}>
                {f.severity === "error" ? "⛔" : f.severity === "warn" ? "⚑" : "•"} {f.label}
              </button>
            ))}
          </div>
        );
      })()}

      {(() => {
        const isProactiveGreetingOnly = messages.length === 1 && Boolean(messages[0]?.tools?.includes("proactive"));
        if (!(messages.length === 0 || isProactiveGreetingOnly || orb !== "idle")) return null;
        return (
          <div className="avatar-stage-wrap">
            {avatarMode === "living" ? (
              <div onClick={onOrbTap}>
                <Suspense fallback={<Orb state={orb} label={councilStep || (step && busy ? `⚙ ${step}…` : undefined)} />}>
                  <AetherLivingAvatar
                    state={orb}
                    compact={messages.length > 0 && !isProactiveGreetingOnly}
                    speechText={messages.length > 0 ? (messages[messages.length - 1]?.role === "assistant" ? messages[messages.length - 1]?.text : "") : ""}
                    label={councilStep || (step && busy ? `⚙ ${step}…` : undefined)}
                    onActivate={toggleMic}
                  />
                </Suspense>
              </div>
            ) : avatarMode === "hologram" ? (
              <div onClick={onOrbTap}>
                <Suspense fallback={<Orb state={orb} label={councilStep || (step && busy ? `⚙ ${step}…` : undefined)} />}>
                  <Hologram
                    state={orb}
                    compact={messages.length > 0 && !isProactiveGreetingOnly}
                    label={councilStep || (step && busy ? `⚙ ${step}…` : undefined)}
                    onActivate={toggleMic}
                  />
                </Suspense>
              </div>
            ) : (
              <div onClick={onOrbTap}>
                <Orb state={orb} label={councilStep || (step && busy ? `⚙ ${step}…` : undefined)} />
              </div>
            )}
            {(messages.length === 0 || isProactiveGreetingOnly) && (
              <div className="avatar-mode-switch" role="group" aria-label="Tryb wizualny awatara JARVIS">
                <button
                  type="button"
                  className={`avatar-mode-btn${avatarMode === "living" ? " on" : ""}`}
                  onClick={() => selectAvatarMode("living")}
                  aria-pressed={avatarMode === "living"}
                >
                  ✨ Postać HD
                </button>
                <button
                  type="button"
                  className={`avatar-mode-btn${avatarMode === "hologram" ? " on" : ""}`}
                  onClick={() => selectAvatarMode("hologram")}
                  aria-pressed={avatarMode === "hologram"}
                >
                  👤 Hologram 3D
                </button>
                <button
                  type="button"
                  className={`avatar-mode-btn${avatarMode === "orb" ? " on" : ""}`}
                  onClick={() => selectAvatarMode("orb")}
                  aria-pressed={avatarMode === "orb"}
                >
                  ◉ Kula Orb
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {(() => {
        // Trial / licencja czasowa — pasek z liczbą dni i przyciskiem przedłużenia (monetyzacja).
        const nudge = licNudgeOff ? null : licenseExpiryNudge(licenseStatus(licInfo));
        if (!nudge) return null;
        const st = licenseStatus(licInfo);
        const urgent = st.expiringSoon || st.expired;
        return (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "6px 12px", margin: "0 8px 4px", fontSize: 12.5, color: urgent ? "#ffcf6b" : "var(--cyan)", border: `1px solid ${urgent ? "#ffcf6b" : "var(--line-strong)"}`, borderRadius: 8, background: "rgba(0,0,0,0.15)", flexWrap: "wrap" }}>
            ⏳ {nudge}
            <button className="chip" style={{ fontSize: 11, padding: "1px 8px" }} onClick={() => setShowRelicense(true)}>Przedłuż</button>
            <button className="chip" style={{ fontSize: 11, padding: "1px 8px" }} onClick={() => setLicNudgeOff(true)} title="Schowaj na teraz" aria-label="Schowaj">✕</button>
          </div>
        );
      })()}

      {privateChat && (
        <div
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "6px 12px", margin: "0 8px 4px", fontSize: 12, color: "var(--gold)", border: "1px solid var(--gold)", borderRadius: 8, background: "rgba(0,0,0,0.15)" }}
          title="Ta rozmowa nie jest zapisywana w historii"
        >
          🕶 Czat prywatny — nie zapisuję tej rozmowy.
          <button className="chip" style={{ fontSize: 11, padding: "1px 8px" }} onClick={togglePrivateChat}>Wyłącz</button>
        </div>
      )}

      {layout.prefs.showExecutionFlow && (
        <ExecutionPipelineBar
          messages={messages}
          busy={busy}
          stepText={councilStep || step || undefined}
          onOpenDiagnostics={() => setRightPanelOpen(true, "diagnostics")}
          onOpenHelp={() => setHelpModuleId("chat")}
        />
      )}

      <Conversation
        messages={messages}
        interim={interim}
        liveId={liveId}
        onSuggest={handleSend}
        onRetry={() => { if (retryTextRef.current && !busyRef.current) void handleSend(retryTextRef.current); }}
        onTrimAndRetry={() => {
          if (retryTextRef.current && !busyRef.current) {
            const q = retryTextRef.current;
            // Usuń wyłącznie ostatni bąbel błędu `⚠`, zachowując 100% wcześniejszych wiadomości czatu!
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              return last?.role === "assistant" && last.text?.startsWith("⚠") ? prev.slice(0, -1) : prev;
            });
            void handleSend(q, { historyLimit: 4 });
          }
        }}
        thinking={busy}
        needsSetup={!readinessSnap.isChatUnlocked}
        readiness={readinessSnap}
        onOpenQrPair={() => setShowUbuntuQr(true)}
        onOpenTasks={() => openScreen("tasks")}
        onOpenKeys={() => setShowSettings(true)}
        onBoss={() => setShowBoss(true)}
        onMemory={() => setShowMemory(true)}
        onVoice={() => setShowVoice(true)}
        onForge={() => setShowForge(true)}
        onFlow={() => setShowFlow(true)}
        onSoul={() => setShowSoul(true)}
        onGalaxy={() => toggleSplit("galaxy")}
        onWeb={() => { setWebContext(null); setShowWeb(true); }}
        onUpdate={() => setShowUpdate(true)}
        updateBadge={
          availableUpdate?.newer && availableUpdate.assetAvailable
            ? (buildLocalTime(availableUpdate.latest) || availableUpdate.latest)
            : undefined
        }
        tasksToday={(store.data.tasks || []).filter((t) => !t.done && (t.due || "").slice(0, 10) === localIsoDate()).length}
      />

      {tip && store.settings.tips !== false && nowCard === "suggestion" && messages.length === 0 && (
        <Suspense fallback={null}>
          <TipBubble tip={tip} onAction={onTipAction} onDismiss={() => setTip(null)} />
        </Suspense>
      )}
      {/* ← Wstecz — pojawia się, gdy jest dokąd wrócić (np. Centrum → ekran). Zachowuje kontekst trasy. */}
      {canGoBack(route) && (
        <button
          type="button"
          aria-label="Wstecz"
          onClick={goBack}
          style={{ position: "fixed", left: 12, top: "calc(env(safe-area-inset-top, 0px) + 10px)", zIndex: 120, minHeight: 44, minWidth: 44, borderRadius: 22, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--text)", fontSize: 16, cursor: "pointer" }}
        >
          ←
        </button>
      )}
      {voiceIssue && (
        <div className="journal-card" style={{ position: "fixed", left: 12, right: 12, bottom: 90, zIndex: 60, borderColor: "var(--gold, #d9a400)" }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>🎙 Wybrany głos jest chwilowo niedostępny — nie zmieniłem go</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{voiceIssue.label} nie odpowiedział. Twój przypięty głos zostaje bez zmian.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "8px 12px", minHeight: 44, borderColor: "var(--cyan, #6ce7ff)" }} onClick={() => { const v = voiceIssue; setVoiceIssue(null); v.retry(); }}>🔁 Ponów</button>
            <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "8px 12px", minHeight: 44 }} onClick={() => { const v = voiceIssue; setVoiceIssue(null); v.useSystemOnce(); }}>🔊 Użyj systemowego tylko teraz</button>
            <button type="button" className="btn" style={{ width: "auto", marginTop: 0, padding: "8px 12px", minHeight: 44 }} onClick={() => setVoiceIssue(null)}>Zamknij</button>
          </div>
        </div>
      )}
      {decision && nowCard === "decision" && (
        <div
          className="journal-card"
          style={{ margin: "0 8px 8px", padding: "8px 10px", display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            🧠 Zauważyłem decyzję: <b>{decision.statement}</b>{decision.due ? ` — termin: ${decision.due}` : ""}. Zapisać w pamięci?
          </span>
          <button
            className="chip on"
            onClick={() => { rememberFact(decisionKey(decision), decisionValue(decision)); toast("Zapisałem decyzję w pamięci ✓"); setDecision(null); }}
          >
            Zapisz
          </button>
          <button className="chip" onClick={() => setDecision(null)} title="Pomiń">✕</button>
        </div>
      )}
      {bgMissions.slice(0, 3).map((m) => (
        <div
          key={m.id}
          className="journal-card"
          style={{ margin: "0 8px 6px", padding: "8px 10px", display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            {m.status === "running" || m.status === "queued"
              ? `⏳ Misja w tle: ${m.title}…`
              : m.status === "done"
                ? `✅ Gotowe w tle: ${m.title}`
                : `⚠ Błąd misji w tle: ${m.title} (${m.error || "nieznany błąd"})`}
          </span>
          {m.status === "done" && m.resultText && (
            <>
              <button
                type="button"
                className="chip on"
                onClick={() => {
                  const replyId = uid();
                  setLiveId(replyId);
                  setMessages((prev) => [
                    ...prev,
                    {
                      id: replyId,
                      role: "assistant",
                      text: m.resultText!,
                      council: m.council,
                      tools: ["mission_queue"],
                      createdAt: Date.now(),
                    },
                  ]);
                  if (store.settings.speak && m.spokenSummary) void speak(m.spokenSummary, store.settings).catch(() => {});
                  missionQueue.dismiss(m.id);
                }}
              >
                Otwórz
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => { if (m.spokenSummary) void speak(m.spokenSummary, { ...store.settings, speak: true }).catch(() => {}); }}
                title="Odsłuchaj wynik głosem"
              >
                🔊
              </button>
            </>
          )}
          <button type="button" className="chip" onClick={() => missionQueue.dismiss(m.id)} title="Zamknij">✕</button>
        </div>
      ))}
      {readinessSnap.isChatUnlocked && (
      <div className="soul-bar" aria-label="Tryby pracy JARVIS">
        {simpleUiMode ? (
          <>
            {(() => {
              const cur = (store.settings.personalityMode || "AUTO") as PersonalityMode;
              const order: PersonalityMode[] = ["AUTO", "ANIOL_STROZ", "KUMPEL", "BOJOWY", "ADWOKAT_DIABLA"];
              const label = cur === "AUTO" ? "✨ Styl: Auto" : `${PERSONALITY_MODES[cur].badge} ${PERSONALITY_MODES[cur].label}`;
              return (
                <button
                  type="button"
                  className="chip on"
                  onClick={() => {
                    const next = order[(order.indexOf(cur) + 1) % order.length];
                    store.setSettings({ personalityMode: next });
                    toast(next === "AUTO" ? "Osobowość: Auto (Refleks/Kora)" : `Tryb: ${PERSONALITY_MODES[next].label}`);
                  }}
                  title="Kliknij, aby przełączyć charakter odpowiedzi (Auto / Anioł Stróż / Kumpel / Bojowy / Krytyk)"
                >
                  {label}
                </button>
              );
            })()}
            <button
              type="button"
              className={store.settings.voiceModeProtocol ? "chip on" : "chip"}
              onClick={() => {
                const next = !store.settings.voiceModeProtocol;
                store.setSettings({ voiceModeProtocol: next });
                toast(next ? "Protokół mówionej polszczyzny: WŁ" : "Protokół mówionej polszczyzny: WYŁ");
              }}
              title="Krótkie, naturalne wypowiedzi pod głos"
            >
              🎙 Głos
            </button>
            <button
              type="button"
              className={store.settings.unfilteredLocal ? "chip chip-uncensored on" : "chip chip-uncensored"}
              onClick={() => {
                const next = !store.settings.unfilteredLocal;
                if (next) {
                  const res = enableOneClickUnfilteredFreeMode();
                  toast(res.message);
                } else {
                  store.setSettings({ unfilteredLocal: false });
                  toast("🔒 Tryb 18+ WYŁ — przywrócono domyślny routing.");
                }
              }}
              title="Tryb kreatywny 18+ bez cenzury (1 klik: wybiera najlepszy darmowy model bez cenzury)"
            >
              {store.settings.unfilteredLocal ? "🔓 18+ WŁ" : "🔓 18+"}
            </button>
            <button
              type="button"
              className={privateChat ? "chip on" : "chip"}
              data-testid="chat-incognito-toggle"
              onClick={togglePrivateChat}
              title="Tryb Incognito: zero pamięci, zero zapisu rozmowy"
            >
              {privateChat ? "🕶 Incognito WŁ" : "🕶 Incognito"}
            </button>
            <button
              type="button"
              className={showFreeModelsMenu ? "chip on" : "chip"}
              data-testid="chat-free-models-btn"
              onClick={() => setShowFreeModelsMenu((v) => !v)}
              title="Wybierz dowolny model NSFW 0 cenzury lub darmowy (0,00 PLN)"
            >
              🔓 Modele NSFW / Darmowe {showFreeModelsMenu ? "▴" : "▾"}
            </button>
            <button
              type="button"
              className={splitOpen && splitTab === "galaxy" ? "chip on" : "chip"}
              onClick={() => toggleSplit("galaxy")}
              title="Otwórz interaktywną Galaktykę 3D (mapa zadań, projektów i pamięci)"
            >
              🌌 Galaktyka 3D
            </button>
            <button
              type="button"
              className="chip"
              onClick={toggleSimpleUiMode}
              title="Pokaż wszystkie zaawansowane tryby (Narada, Pokaż kamerą, Operator, wszystkie osobowości)"
            >
              ⚙ Więcej ▾
            </button>
          </>
        ) : (
          <>
            {(["AUTO", "ANIOL_STROZ", "KUMPEL", "BOJOWY", "ADWOKAT_DIABLA"] as PersonalityMode[]).map((mode) => {
              const active = (store.settings.personalityMode || "AUTO") === mode;
              const label = mode === "AUTO" ? "Auto" : `${PERSONALITY_MODES[mode].badge} ${PERSONALITY_MODES[mode].label}`;
              const hint = mode === "AUTO" ? "Router Refleks/Kora sam dobiera styl" : PERSONALITY_MODES[mode].shortHint;
              return (
                <button
                  key={mode}
                  type="button"
                  className={active ? "chip on" : "chip"}
                  onClick={() => {
                    store.setSettings({ personalityMode: mode });
                    toast(mode === "AUTO" ? "Osobowość: Auto (Refleks/Kora)" : `Tryb: ${PERSONALITY_MODES[mode].label}`);
                  }}
                  title={hint}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              className={store.settings.voiceModeProtocol ? "chip on" : "chip"}
              onClick={() => {
                const next = !store.settings.voiceModeProtocol;
                store.setSettings({ voiceModeProtocol: next });
                toast(next ? "Protokół mówionej polszczyzny: WŁ" : "Protokół mówionej polszczyzny: WYŁ");
              }}
              title="Krótkie, naturalne wypowiedzi pod głos (max 2–3 zdania, zero markdownu)"
            >
              Głos
            </button>
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  const topic = await requestPrompt({
                    title: "Rada Ekspertów",
                    message: "Temat dla Rady Ekspertów (Inżynier + Strateg + Krytyk):",
                    placeholder: "np. czy warto migrować z chmury na własny serwer?",
                    confirmLabel: "Zwołaj naradę",
                  });
                  if (topic && topic.trim()) void handleSend(`Narada: ${topic.trim()}`);
                })();
              }}
              title="Rada Ekspertów: Inżynier-Praktyk + Strateg-Finansista + Sceptyczny Krytyk równolegle"
            >
              Narada
            </button>
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => { void handleLiveVision(); }}
              title="Oczy w terenie (Pokaż Jarvisowi): szybka klatka z tylnej kamery + krótka instrukcja głosowa"
            >
              Pokaż
            </button>
            <button
              type="button"
              className={store.settings.unfilteredLocal ? "chip chip-uncensored on" : "chip chip-uncensored"}
              onClick={() => {
                const next = !store.settings.unfilteredLocal;
                if (next) {
                  const res = enableOneClickUnfilteredFreeMode();
                  toast(res.message);
                } else {
                  store.setSettings({ unfilteredLocal: false });
                  toast("🔒 Tryb 18+ WYŁ — przywrócono domyślny routing.");
                }
              }}
              title="Tryb kreatywny 18+ bez cenzury (1 klik: wybiera najlepszy darmowy model bez cenzury)"
            >
              {store.settings.unfilteredLocal ? "🔓 18+ WŁ" : "🔓 18+"}
            </button>
            <button
              type="button"
              className={privateChat ? "chip on" : "chip"}
              onClick={togglePrivateChat}
              title="Tryb Incognito: zero pamięci, zero zapisu rozmowy"
            >
              {privateChat ? "🕶 Incognito WŁ" : "🕶 Incognito"}
            </button>
            <button
              type="button"
              className={showFreeModelsMenu ? "chip on" : "chip"}
              onClick={() => setShowFreeModelsMenu((v) => !v)}
              title="Wybierz dowolny model NSFW 0 cenzury lub darmowy (0,00 PLN)"
            >
              🔓 Modele NSFW / Darmowe {showFreeModelsMenu ? "▴" : "▾"}
            </button>
            <button
              type="button"
              className={store.settings.autonomyProfile === "UNRESTRICTED" || store.settings.autonomyProfile === "FULL" || store.settings.autonomyProfile === "OPERATOR" ? "chip on" : "chip"}
              onClick={() => {
                const cur = store.settings.autonomyProfile;
                const next = cur === "UNRESTRICTED" ? "STANDARD" : cur === "FULL" ? "UNRESTRICTED" : cur === "OPERATOR" ? "FULL" : "OPERATOR";
                store.setSettings({
                  autonomyProfile: next,
                  ...(next === "UNRESTRICTED" ? { bossFullAccess: true, requireConsentAlways: false } : {}),
                  ...(next === "FULL" ? { requireConsentAlways: false } : {}),
                });
                toast(
                  next === "UNRESTRICTED"
                    ? "🔓 Pełne uprawnienia MAX: wszystko działa bez klikania Akceptuj (tylko hasła i 112 chronione)"
                    : next === "FULL"
                      ? "⚡ Tryb A→Z: SMS, telefon, apki, nawigacja i mail bez pytań (hasła i płatności chronione)"
                      : next === "OPERATOR"
                        ? "Tryb Operatora: codzienne otwieranie/nawigacja płynnie, SMS/wysyłki z potwierdzeniem"
                        : "Tryb Standard: potwierdzenia akcji zewnętrznych",
                );
              }}
              title="Profil autonomii: Standard → Operator → ⚡ A→Z → 🔓 MAX (bez klikania Akceptuj)"
            >
              {store.settings.autonomyProfile === "UNRESTRICTED"
                ? "🔓 MAX"
                : store.settings.autonomyProfile === "FULL"
                  ? "⚡ A→Z"
                  : store.settings.autonomyProfile === "OPERATOR"
                    ? "Operator"
                    : "Standard"}
            </button>
            <button
              type="button"
              className="chip"
              onClick={toggleSimpleUiMode}
              title="Zwiń pasek do Trybu Prostego"
            >
              Zwiń ▴
            </button>
          </>
        )}
      </div>
      )}
      {showFreeModelsMenu && (
        <div
          role="region"
          aria-label="Darmowe modele i tryb bez cenzury"
          data-testid="chat-free-models-menu"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 6,
            padding: "8px 12px",
            margin: "4px 12px 6px",
            borderRadius: 10,
            background: "rgba(10, 18, 16, 0.96)",
            border: "1px solid rgba(50, 217, 137, 0.35)",
          }}
        >
          <button
            type="button"
            className="chip chip-uncensored on"
            style={{ minHeight: 38 }}
            onClick={() => {
              const res = enableOneClickUnfilteredFreeMode({ withIncognito: true });
              setPrivateChat(true);
              setMessages([]);
              setActiveId(uid());
              setLiveId(null);
              setShowFreeModelsMenu(false);
              toast(res.message);
            }}
          >
            🔓 18+ + 🕶 Incognito (1 klik)
          </button>
          {listFreeModelPresets().map((fp) => (
            <button
              key={fp.id}
              type="button"
              className={store.settings.provider === fp.provider && store.settings.model === fp.model ? "chip on" : "chip"}
              style={{ minHeight: 38, opacity: fp.availableNow ? 1 : 0.72 }}
              title={fp.notePl}
              onClick={() => {
                toast(applyQuickModelChoice({ provider: fp.provider, model: fp.model, label: fp.label }, { wakeGpu: false }));
                setShowFreeModelsMenu(false);
              }}
            >
              {fp.badge} {fp.label}{fp.availableNow ? "" : " (dodaj)"}
            </button>
          ))}
          {colabStatus.state === "online" &&
            colabCatalog
              .filter((m) => m.uncensored && m.fits && m.id !== (colabStatus.model || store.settings.model))
              .map((m) => (
                <button
                  key={`colab-nsfw-${m.id}`}
                  type="button"
                  className="chip chip-uncensored"
                  disabled={Boolean(modelSwitchBusy)}
                  style={{ minHeight: 38 }}
                  title={`${m.tagline} (~${m.estVramGb} GB VRAM)`}
                  onClick={async () => {
                    setModelSwitchBusy(m.label);
                    setShowFreeModelsMenu(false);
                    toast(`⏳ Ładuję ${m.label} na GPU Google Colab…`);
                    const res = await switchColabModelLive(m.id);
                    setModelSwitchBusy("");
                    toast(res.message);
                    if (res.ok) {
                      void fetchColabModelCatalog(4500).then(setColabCatalog);
                      void probeAllConfiguredModelsLive(2800);
                    }
                  }}
                >
                  {modelSwitchBusy === m.label ? "⏳ " : `${m.badge} `}Colab: {m.label} 🔓
                </button>
              ))}
        </div>
      )}
      <Composer
        onSend={(text, opts) => {
          if (liveSession.active && liveSession.mode === "live" && !opts?.multiStep && !pendingImage && sendTextToLive(text)) {
            return;
          }
          return handleSend(text, opts);
        }}
        onStop={stopGeneration}
        onMic={toggleMic}
        onRecall={(q) => { setRecallSeed(q); setShowRecall(true); }}
        onAttach={attachImage}
        onAttachFile={attachImageFile}
        onRemoveImage={() => setPendingImage(null)}
        onCommandPalette={() => setShowCmd(true)}
        imagePreview={pendingImage ? `data:${pendingImage.mediaType};base64,${pendingImage.data}` : null}
        micOn={micOn}
        busy={busy}
        micSupported={micSupported}
        councilAvailable={councilMembers(3).length >= 2}
        externalDraft={externalDraft}
        lockedReason={readinessSnap.isChatUnlocked ? null : readinessSnap.headline}
        conversationMode={liveSession.mode}
        onConversationModeChange={(mode) => setConversationMode(mode)}
        liveActive={liveSession.active}
        onToggleLive={() => (liveSession.active ? endLiveSession() : openLive("full", liveSession.mode === "chat" ? "live" : liveSession.mode))}
      />

      {/* Droga do 100% — pokazywana na pustym ekranie startowym (bez zagracania aktywnej rozmowy). */}
      {(() => {
        if (completionHidden || !readinessSnap.isChatUnlocked || messages.length > 0) return null;
        const r = completionReport(store.settings);
        if (!r.next || r.percent >= 100) return null;
        const step = r.next;
        const apply = () => {
          if (step.patch) { store.setSettings(step.patch); toast(`Zrobione: ${step.title} ✓`); }
          else if (step.openScreen === "profile") setShowProfile(true);
          else setShowSettings(true);
        };
        return (
          <div className="journal-card" style={{ margin: "6px 2px 2px", padding: "8px 11px", display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, borderLeft: "3px solid var(--cyan)" }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              Gotowość <b>{r.percent}%</b> · następny krok: <b>{step.title}</b>{step.patch ? " — Szef zrobi to sam" : ""}.
            </span>
            <button type="button" className="chip on" onClick={apply}>{step.patch ? "Zrób" : "Otwórz"}</button>
            <button type="button" className="chip" onClick={() => setCompletionHidden(true)} title="Później" aria-label="Ukryj krok">×</button>
          </div>
        );
      })()}

      {/* 💬 Sugestie dalszych pytań (Perplexity-style) — po odpowiedzi, gdy czat odblokowany i nie pracujesz. */}
      {(() => {
        if (busy || !readinessSnap.isChatUnlocked || store.settings.tips === false || messages.length === 0) return null;
        const last = messages[messages.length - 1];
        if (last.role !== "assistant" || !last.text || last.text.startsWith("⚠")) return null;
        const lastUser = [...messages].reverse().find((m) => m.role === "user")?.text || "";
        const sugg = followUps(lastUser, last.text);
        if (!sugg.length) return null;
        return (
          <div className="followups">
            {sugg.map((s, i) => (
              <button key={i} type="button" className="chip" onClick={() => handleSend(s)} title="Zapytaj dalej">💬 {s}</button>
            ))}
          </div>
        );
      })()}

      {/* ✨ Wartość dnia — co JARVIS realnie zrobił za Ciebie (z audytu). Etyczny haczyk. */}
      {(() => {
        const v = valueToday(store.data.audit || []);
        if (v.actions < 1) return null;
        return (
          <button type="button" className="value-card" onClick={() => setShowAudit(true)} title="Zobacz, co JARVIS zrobił (dziennik działań)">
            ✨ Dziś JARVIS zrobił za Ciebie <b>{v.actions}</b> {v.actions === 1 ? "rzecz" : v.actions < 5 ? "rzeczy" : "rzeczy"} — oszczędził Ci {prettyMinutes(v.minutes)}.
          </button>
        );
      })()}
      </div>

      {splitOpen && (
        <Suspense fallback={<aside className="split-dock split-dock-loading" aria-busy="true">Otwieram przestrzeń roboczą…</aside>}>
          <SplitWorkspace
            tab={splitTab}
            onChangeTab={setSplitTab}
            onClose={() => setSplitOpen(false)}
            onAsk={(prompt) => { void handleSend(prompt); }}
            onOpenHelp={(id) => setHelpModuleId(id)}
            onFoveatedInspect={isDesktop() ? () => { void handleFoveatedInspect(); } : undefined}
            onOpenScreen={(id) => {
              if (id === "settings") {
                dispatch({ type: "open", screen: "settings", ctx: { tab: "voice", anchor: "set-colab" } satisfies SettingsRouteContext });
              } else {
                openScreen(id);
              }
            }}
          />
        </Suspense>
      )}

      {layout.rightOpen ? (
        <>
          <ResizeSplitter
            orientation="vertical"
            label="Zmień szerokość prawego panelu kontekstowego"
            currentValue={layout.rightWidth}
            minValue={LAYOUT_LIMITS.rightMin}
            maxValue={LAYOUT_LIMITS.rightMax}
            testId="right-panel-splitter"
            onDeltaResize={(delta) => setRightPanelWidth(layout.rightWidth - delta)}
            onReset={() => setRightPanelWidth(372)}
          />
          <Suspense fallback={null}>
            <ContextInspectorPanel
              layout={layout}
              messages={messages}
              busy={busy}
              stepText={councilStep || step || undefined}
              activeScreen={route.screen}
              onClose={() => setRightPanelOpen(false)}
              onOpenScreen={(id) => openScreen(id)}
              onOpenHelp={(id) => setHelpModuleId(id)}
              onOpenGuardian={() => setShowGuardian(true)}
              onRunPrompt={(prompt) => { void handleSend(prompt); }}
              onFoveatedInspect={isDesktop() ? () => { void handleFoveatedInspect(); } : undefined}
            />
          </Suspense>
        </>
      ) : (
        <button
          type="button"
          className="acc-edge-reveal is-right"
          onClick={() => setRightPanelOpen(true)}
          title="Otwórz Prawy Panel Kontekstowy (Ctrl+Shift+I)"
          aria-label="Otwórz prawy panel"
          data-testid="reveal-right-panel-btn"
        >
          <ChevronLeft size={14} />
          <span>Inspektor</span>
        </button>
      )}
        </div>

        {layout.bottomOpen && (
          <>
            <ResizeSplitter
              orientation="horizontal"
              label="Zmień wysokość dolnego panelu roboczego"
              currentValue={layout.bottomHeight}
              minValue={LAYOUT_LIMITS.bottomMin}
              maxValue={LAYOUT_LIMITS.bottomMax}
              testId="bottom-panel-splitter"
              onDeltaResize={(delta) => setBottomPanelHeight(layout.bottomHeight - delta)}
              onReset={() => setBottomPanelHeight(210)}
            />
            <Suspense fallback={null}>
              <BottomWorkbenchDrawer
                layout={layout}
                onClose={() => setBottomPanelOpen(false)}
                onOpenScreen={(id) => openScreen(id)}
                onRunPrompt={(prompt) => { void handleSend(prompt); }}
              />
            </Suspense>
          </>
        )}
      </div>

      {/* ⬢ Szef widoczny dopiero po odblokowaniu silnika AI (żeby nie otwierał niedziałającego agenta). */}
      {readinessSnap.isChatUnlocked && <BossFab onOpen={() => setShowBoss(true)} />}

      {showVoice && (
        <ScreenBoundary name="Tryb Słuchawki" onBack={() => { releaseVoice("headset"); setShowVoice(false); }}>
          <HeadsetMode onClose={() => { releaseVoice("headset"); setShowVoice(false); }} />
        </ScreenBoundary>
      )}
      {showAdmin && (
        <ScreenBoundary name="Panel Administratora" onBack={() => setShowAdmin(false)}>
          <AdminPanel onClose={() => setShowAdmin(false)} />
        </ScreenBoundary>
      )}
      {showCards && (
        <ScreenBoundary name="Kapsuły Wiedzy" onBack={() => setShowCards(false)}>
          <Cards onClose={() => setShowCards(false)} />
        </ScreenBoundary>
      )}
      {showTranscribe && (
        <ScreenBoundary name="Transkrypcja" onBack={() => setShowTranscribe(false)}>
          <Transcribe onClose={() => setShowTranscribe(false)} />
        </ScreenBoundary>
      )}
      {showProfile && (
        <ScreenBoundary name="Mój profil" onBack={() => setShowProfile(false)}>
          <Profile onClose={() => setShowProfile(false)} />
        </ScreenBoundary>
      )}
      {showTasks && (
        <ScreenBoundary name="Zadania" onBack={() => setShowTasks(false)}>
          <TaskHub onClose={() => setShowTasks(false)} />
        </ScreenBoundary>
      )}
      {showTranslator && (
        <ScreenBoundary name="Tłumacz na żywo" onBack={() => setShowTranslator(false)}>
          <Translator onClose={() => setShowTranslator(false)} />
        </ScreenBoundary>
      )}
      {showBargain && (
        <ScreenBoundary name="Łowca Okazji" onBack={() => setShowBargain(false)}>
          <BargainHunter onClose={() => setShowBargain(false)} />
        </ScreenBoundary>
      )}
      {showWhereToBuy && (
        <ScreenBoundary name="Gdzie kupić" onBack={() => setShowWhereToBuy(false)}>
          <WhereToBuy onClose={() => setShowWhereToBuy(false)} />
        </ScreenBoundary>
      )}
      {showShoppingList && (
        <ScreenBoundary name="Lista zakupów" onBack={() => setShowShoppingList(false)}>
          <ShoppingList onClose={() => setShowShoppingList(false)} />
        </ScreenBoundary>
      )}
      {showNotifs && (
        <ScreenBoundary name="Powiadomienia" onBack={() => setShowNotifs(false)}>
          <Notifications
            onClose={() => setShowNotifs(false)}
            onTasks={() => { setShowNotifs(false); setShowTasks(true); }}
            onSales={() => { setShowNotifs(false); setShowSales(true); }}
            onCards={() => { setShowNotifs(false); setShowCards(true); }}
          />
        </ScreenBoundary>
      )}
      {showSettings && (
        <ScreenBoundary name="Ustawienia" onBack={closeSettings}>
          <SettingsPanel initialTab={settingsRoute?.tab} initialAnchor={settingsRoute?.anchor} onClose={closeSettings} />
        </ScreenBoundary>
      )}
      {showPanels && (
        <ScreenBoundary name="Dane i kopia" onBack={() => setShowPanels(false)}>
          <Panels onClose={() => setShowPanels(false)} />
        </ScreenBoundary>
      )}
      {showLive && (
        <ScreenBoundary name="Rozmowa na żywo" onBack={() => setShowLive(false)}>
          <LiveOverlay
            onClose={() => setShowLive(false)}
            onOpenSettings={() => setShowSettings(true)}
            minimized={liveSession.view !== "full"}
            onMinimize={() => setLiveView("dock")}
            recentMessages={messages.slice(-8).map((m) => ({ role: m.role, text: m.text, channel: m.channel }))}
            onSyncTranscript={(turns) => {
              if (!turns.length) return;
              setMessages((prev) => [
                ...prev,
                ...turns.map((t) => ({
                  id: uid(),
                  role: t.role,
                  text: t.text,
                  model: t.model,
                  channel: "voice" as const,
                  tools: t.role === "assistant" ? ["live-voice"] : undefined,
                  createdAt: t.at || Date.now(),
                })),
              ]);
            }}
          />
        </ScreenBoundary>
      )}
      {showHistory && (
        <ScreenBoundary name="Historia rozmów" onBack={() => setShowHistory(false)}>
          <ChatHistory activeId={activeId} onOpen={openChat} onClose={() => setShowHistory(false)} />
        </ScreenBoundary>
      )}
      {showProjects && (
        <ScreenBoundary name="Projekty" onBack={() => setShowProjects(false)}>
          <Projects onClose={() => setShowProjects(false)} />
        </ScreenBoundary>
      )}
      {showJournal && (
        <ScreenBoundary name="Dziennik" onBack={() => setShowJournal(false)}>
          <Journal onClose={() => setShowJournal(false)} />
        </ScreenBoundary>
      )}
      {showSales && (
        <ScreenBoundary name="Sprzedaż / CRM" onBack={() => setShowSales(false)}>
          <SalesCrm
            initialTab="actionable"
            onClose={() => setShowSales(false)}
            onWeb={(ctx) => { setWebContext(ctx ?? null); setShowSales(false); setShowWeb(true); }}
            onMoney={() => { setShowSales(false); setShowMoney(true); }}
            onConnections={openConnectionSettings}
          />
        </ScreenBoundary>
      )}
      {showMoney && (
        <ScreenBoundary name="Zarabianie" onBack={() => setShowMoney(false)}>
          <MoneyHub
            onClose={() => setShowMoney(false)}
            onSales={() => { setShowMoney(false); setShowSales(true); }}
            onWeb={() => { setWebContext(null); setShowMoney(false); setShowWeb(true); }}
          />
        </ScreenBoundary>
      )}
      {showHelp && (
        <ScreenBoundary name="Pomoc" onBack={() => setShowHelp(false)}>
          <Help onClose={() => setShowHelp(false)} onFaq={() => setShowFaq(true)} />
        </ScreenBoundary>
      )}
      {showRelicense && (
        <ScreenBoundary name="Licencja" onBack={() => setShowRelicense(false)}>
          <LicenseGate
            onActivated={() => { setShowRelicense(false); checkActivation().then((r) => { setLicInfo(r); setLicensed(r.valid); setLicNudgeOff(false); }); }}
            onClose={() => setShowRelicense(false)}
          />
        </ScreenBoundary>
      )}
      {showUbuntuQr && (
        <ScreenBoundary name="Parowanie Ubuntu QR" onBack={() => setShowUbuntuQr(false)}>
          <UbuntuQrBridgeModal onClose={() => setShowUbuntuQr(false)} />
        </ScreenBoundary>
      )}
      {showModelWarehouse && (
        <ScreenBoundary name="Magazyn Modeli AI (Drive)" onBack={() => setShowModelWarehouse(false)}>
          <ModelWarehouseModal
            onClose={() => setShowModelWarehouse(false)}
            onOpenStudio={() => setShowStudio(true)}
          />
        </ScreenBoundary>
      )}
      {showMore && (
        <ScreenBoundary name="Centrum" onBack={() => setShowMore(false)}>
          <More
            onProjects={() => setShowProjects(true)}
            onJournal={() => setShowJournal(true)}
            onMoney={() => setShowMoney(true)}
            onSales={() => setShowSales(true)}
            onHistory={() => setShowHistory(true)}
            onData={() => setShowPanels(true)}
            onGadgets={() => setShowGadgets(true)}
            onHud={() => setShowHud(true)}
            onStudio={() => setShowStudio(true)}
            onGuardian={() => setShowGuardian(true)}
            onBoss={() => setShowBoss(true)}
            onRecall={() => setShowRecall(true)}
            onMind={() => setShowMind(true)}
            onGoal={() => setShowGoal(true)}
            onForge={() => setShowForge(true)}
            onAntigravity={() => setShowAntigravity(true)}
            onDualCortex={() => setShowDualCortex(true)}
            onFlow={() => setShowFlow(true)}
            onSoul={() => setShowSoul(true)}
            onGalaxy={() => setShowGalaxy(true)}
            onIntegrations={() => setShowIntegrations(true)}
            onUpdate={() => setShowUpdate(true)}
            onGrowthDay={() => setShowGrowthDay(true)}
            onCandidates={() => setShowCandidates(true)}
            onGoalStatus={() => setShowGoalStatus(true)}
            onCommand={() => setShowCmd(true)}
            onWeb={() => { setWebContext(null); setShowWeb(true); }}
            onScreen={isDesktop() ? lookAtScreen : undefined}
            onHelp={() => setShowHelp(true)}
            onAdmin={() => setShowAdmin(true)}
            onCards={() => setShowCards(true)}
            onTranscribe={() => setShowTranscribe(true)}
            onProfile={() => setShowProfile(true)}
            onTasks={() => setShowTasks(true)}
            onTranslator={() => setShowTranslator(true)}
            onBargain={() => setShowBargain(true)}
            onWhereToBuy={() => setShowWhereToBuy(true)}
            onShoppingList={() => setShowShoppingList(true)}
            onNotifications={() => setShowNotifs(true)}
            onStatus={() => setShowStatus(true)}
            onCosts={() => setShowCosts(true)}
            onMemory={() => setShowMemory(true)}
            onAudit={() => setShowAudit(true)}
            onSent={() => setShowSent(true)}
            onContent={() => setShowContent(true)}
            onBrand={() => setShowBrand(true)}
            onMail={() => { setMailPreset(null); setShowMail(true); }}
            onFinance={() => setShowFinance(true)}
            onImpuls={() => setShowImpuls(true)}
            onAds={() => setShowAds(true)}
            onClose={() => setShowMore(false)}
          />
        </ScreenBoundary>
      )}
      {showIntegrations && (
        <ScreenBoundary name="Integracje" onBack={() => setShowIntegrations(false)}>
          <IntegrationsHub
            onClose={() => setShowIntegrations(false)}
            onOpenSettings={() => setShowSettings(true)}
          />
        </ScreenBoundary>
      )}
      {showStatus && (
        <ScreenBoundary name="Stan systemu" onBack={() => setShowStatus(false)}>
          <SystemStatus onClose={() => setShowStatus(false)} />
        </ScreenBoundary>
      )}
      {showCloudControl && (
        <ScreenBoundary name="ARTUR CLOUD CONTROL" onBack={() => setShowCloudControl(false)}>
          <div className="ows-embedded-workspace">
            <ArturCloudControl onOpenColabSettings={() => dispatch({ type: "open", screen: "settings", ctx: { tab: "voice", anchor: "set-colab" } satisfies SettingsRouteContext })} />
          </div>
        </ScreenBoundary>
      )}
      {showCommandCenter && (
        <ScreenBoundary name="JARVIS COMMAND CENTER 3.0" onBack={() => setShowCommandCenter(false)}>
          <div className="ows-embedded-workspace">
            <JarvisCommandCenter
              onOpenLive={() => setShowVoice(true)}
              onOpenCloudControl={() => setShowCloudControl(true)}
              onOpenSettings={() => dispatch({ type: "open", screen: "settings", ctx: { tab: "voice", anchor: "set-colab" } satisfies SettingsRouteContext })}
            />
          </div>
        </ScreenBoundary>
      )}
      {showCosts && (
        <ScreenBoundary name="Koszty" onBack={() => setShowCosts(false)}>
          <CostPanel onClose={() => setShowCosts(false)} />
        </ScreenBoundary>
      )}
      {showMemory && (
        <ScreenBoundary name="Pamięć" onBack={() => setShowMemory(false)}>
          <MemoryCenter onClose={() => setShowMemory(false)} />
        </ScreenBoundary>
      )}
      {showAudit && (
        <ScreenBoundary name="Dziennik działań" onBack={() => setShowAudit(false)}>
          <AuditLog onClose={() => setShowAudit(false)} />
        </ScreenBoundary>
      )}
      {showSent && (
        <ScreenBoundary name="Wysłane" onBack={() => setShowSent(false)}>
          <SentBox onClose={() => setShowSent(false)} />
        </ScreenBoundary>
      )}
      {showBrand && (
        <ScreenBoundary name="Marketing" onBack={() => setShowBrand(false)}>
          <MarketingWorkspace initialTab="brand" onClose={() => setShowBrand(false)} />
        </ScreenBoundary>
      )}
      {showMail && (
        <ScreenBoundary name="Wyślij e-mail" onBack={() => { setShowMail(false); setMailPreset(null); }}>
          <MailCompose
            onClose={() => { setShowMail(false); setMailPreset(null); }}
            presetTo={mailPreset?.to || ""}
            presetSubject={mailPreset?.subject || ""}
            presetBody={mailPreset?.body || ""}
          />
        </ScreenBoundary>
      )}
      {showImpuls && (
        <ScreenBoundary name="ImPULS Finanse | Akademia A–Z" onBack={() => setShowImpuls(false)}>
          <ImpulsCenter
            onClose={() => setShowImpuls(false)}
            onAskJarvis={(prompt) => {
              setShowImpuls(false);
              void handleSend(prompt);
            }}
            onOpenMail={(preset) => {
              setMailPreset(preset);
              setShowImpuls(false);
              setShowMail(true);
            }}
          />
        </ScreenBoundary>
      )}
      {showAgentWorkspace && (
        <ScreenBoundary name="Agent Workspace" onBack={() => setShowAgentWorkspace(false)}>
          <AgentWorkspace onClose={() => setShowAgentWorkspace(false)} />
        </ScreenBoundary>
      )}
      {showSkillsManager && (
        <ScreenBoundary name="Skills Manager" onBack={() => setShowSkillsManager(false)}>
          <SkillsManagerWorkspace onClose={() => setShowSkillsManager(false)} />
        </ScreenBoundary>
      )}
      {showBrowserOperator && (
        <ScreenBoundary name="Browser Operator" onBack={() => setShowBrowserOperator(false)}>
          <BrowserOperatorWorkspace onClose={() => setShowBrowserOperator(false)} />
        </ScreenBoundary>
      )}
      {showElectronicLab && (
        <ScreenBoundary name="Electronic Lab" onBack={() => setShowElectronicLab(false)}>
          <ElectronicLabWorkspace onClose={() => setShowElectronicLab(false)} />
        </ScreenBoundary>
      )}
      {showIotHub && (
        <ScreenBoundary name="IoT & 3D Print Hub" onBack={() => setShowIotHub(false)}>
          <IotAndPrintWorkspace onClose={() => setShowIotHub(false)} />
        </ScreenBoundary>
      )}
      {showWorldBrain && (
        <ScreenBoundary name="World Brain" onBack={() => setShowWorldBrain(false)}>
          <WorldBrainWorkspace onClose={() => setShowWorldBrain(false)} />
        </ScreenBoundary>
      )}
      {showMissionControl && (
        <ScreenBoundary name="Mission Control" onBack={() => setShowMissionControl(false)}>
          <MissionControlWorkspace onClose={() => setShowMissionControl(false)} />
        </ScreenBoundary>
      )}
      {showPortableProfile && (
        <ScreenBoundary name="Portable Profile Center" onBack={() => setShowPortableProfile(false)}>
          <PortableProfileCenter onClose={() => setShowPortableProfile(false)} />
        </ScreenBoundary>
      )}
      {showShowcase && (
        <ScreenBoundary name="Live Showcase Mode" onBack={() => { setShowcaseAutoStart(false); setShowShowcase(false); }}>
          <ShowcaseWorkspace
            autoStart={showcaseAutoStart}
            onResetAutoStart={() => setShowcaseAutoStart(false)}
            onClose={() => { setShowcaseAutoStart(false); setShowShowcase(false); }}
          />
        </ScreenBoundary>
      )}
      {showFinance && (
        <ScreenBoundary name="Finanse" onBack={() => setShowFinance(false)}>
          <FinancialDashboard onClose={() => setShowFinance(false)} />
        </ScreenBoundary>
      )}
      {showContent && (
        <ScreenBoundary name="Marketing" onBack={() => setShowContent(false)}>
          <MarketingWorkspace initialTab="content" onClose={() => setShowContent(false)} />
        </ScreenBoundary>
      )}
      {showAds && (
        <ScreenBoundary name="Marketing" onBack={() => setShowAds(false)}>
          <MarketingWorkspace initialTab="campaigns" onClose={() => setShowAds(false)} />
        </ScreenBoundary>
      )}
      {showFaq && (
        <ScreenBoundary name="FAQ" onBack={() => setShowFaq(false)}>
          <FAQ onClose={() => setShowFaq(false)} />
        </ScreenBoundary>
      )}
      {showStudio && (
        <ScreenBoundary name="Studio Obrazów" onBack={() => setShowStudio(false)}>
          <Studio onClose={() => setShowStudio(false)} />
        </ScreenBoundary>
      )}
      {showGuardian && (
        <ScreenBoundary name="Strażnik" onBack={() => setShowGuardian(false)}>
          <Guardian
            onClose={() => setShowGuardian(false)}
            onRun={(id) => {
              // Strażnik „robi za mnie": zamknij Strażnika i uruchom funkcję / otwórz jej ustawienia.
              const cmd = commands.find((c) => c.id === id);
              if (!cmd) return;
              setShowGuardian(false);
              cmd.run();
            }}
          />
        </ScreenBoundary>
      )}
      {showMind && (
        <ScreenBoundary name="Umysł JARVISA" onBack={() => setShowMind(false)}>
          <Mind onClose={() => setShowMind(false)} />
        </ScreenBoundary>
      )}
      {showGoal && (
        <ScreenBoundary name="Zleć cel" onBack={() => setShowGoal(false)}>
          <GoalRunner onClose={() => setShowGoal(false)} />
        </ScreenBoundary>
      )}
      {showGrowthDay && (
        <ScreenBoundary name="Plan dnia" onBack={() => setShowGrowthDay(false)}>
          <GrowthDayPanel onClose={() => setShowGrowthDay(false)} />
        </ScreenBoundary>
      )}
      {showCandidates && (
        <ScreenBoundary name="Kandydaci leadów" onBack={() => setShowCandidates(false)}>
          <SalesCrm
            initialTab="found"
            onClose={() => setShowCandidates(false)}
            onWeb={(ctx) => { setWebContext(ctx ?? null); setShowCandidates(false); setShowWeb(true); }}
            onConnections={openConnectionSettings}
          />
        </ScreenBoundary>
      )}
      {showGoalStatus && (
        <ScreenBoundary name="Cele (autonomia)" onBack={() => setShowGoalStatus(false)}>
          <GoalStatusPanel onClose={() => setShowGoalStatus(false)} />
        </ScreenBoundary>
      )}
      {showForge && (
        <ScreenBoundary name="Jarvis Forge" onBack={() => setShowForge(false)}>
          <ForgeWorkspace onClose={() => setShowForge(false)} />
        </ScreenBoundary>
      )}
      {showAether && (
        <ScreenBoundary name="JARVIS AETHER Omniverse" onBack={() => setShowAether(false)}>
          <AetherOmniverseWorkspace onClose={() => setShowAether(false)} />
        </ScreenBoundary>
      )}
      {showAntigravity && (
        <ScreenBoundary name="Antigravity K53" onBack={() => setShowAntigravity(false)}>
          <AntigravityK53Panel onClose={() => setShowAntigravity(false)} />
        </ScreenBoundary>
      )}
      {showDualCortex && (
        <ScreenBoundary name="Dual-Cortex" onBack={() => setShowDualCortex(false)}>
          <DualCortexCockpit
            onClose={() => setShowDualCortex(false)}
            onOpenQrPair={() => { setShowDualCortex(false); setShowUbuntuQr(true); }}
            onOpenLiveVoice={() => { setShowDualCortex(false); openLive("full"); }}
          />
        </ScreenBoundary>
      )}
      {showUpdate && (
        <ScreenBoundary name="Centrum Aktualizacji" onBack={() => setShowUpdate(false)}>
          <UpdateModal
            initialInfo={availableUpdate}
            onInfoChange={setAvailableUpdate}
            onClose={() => setShowUpdate(false)}
          />
        </ScreenBoundary>
      )}
      {showFlow && (
        <ScreenBoundary name="JARVIS Flow" onBack={() => setShowFlow(false)}>
          <FlowCockpit
            onClose={() => setShowFlow(false)}
            onDebrief={(prompt) => {
              void handleSend(prompt);
            }}
          />
        </ScreenBoundary>
      )}
      {showSoul && (
        <ScreenBoundary name="Anioł Stróż" onBack={() => setShowSoul(false)}>
          <GuardianSoulModal
            onClose={() => setShowSoul(false)}
            onStartTalk={(prompt) => {
              void handleSend(prompt);
            }}
          />
        </ScreenBoundary>
      )}
      {showGalaxy && (
        <ScreenBoundary name="Galaktyka 3D" onBack={() => setShowGalaxy(false)}>
          <NeuralGalaxy
            onClose={() => setShowGalaxy(false)}
            onAsk={(prompt) => {
              void handleSend(prompt);
            }}
            onOpenScreen={(id) => openScreen(id)}
          />
        </ScreenBoundary>
      )}
      {showCmd && (
        <ScreenBoundary name="Polecenia" onBack={() => setShowCmd(false)}>
          <CommandPalette
            commands={commands}
            onClose={() => setShowCmd(false)}
            onOpenScreen={(id) => openScreen(id)}
            onQuickFixCaptured={(desc) => toast(`Zapisano do poprawy (/fix): ${desc}`)}
          />
        </ScreenBoundary>
      )}
      {showRecall && (
        <ScreenBoundary name="Recall" onBack={() => { setShowRecall(false); setRecallSeed(""); }}>
          <Recall
            seed={recallSeed}
            onClose={() => { setShowRecall(false); setRecallSeed(""); }}
            onOpenChat={(id) => { const s = loadChats().find((c) => c.id === id); if (s) openChat(s); }}
          />
        </ScreenBoundary>
      )}
      {showBoss && (
        <ScreenBoundary name="Tryb Szefa" onBack={() => setShowBoss(false)}>
          <BossMode onClose={() => setShowBoss(false)} />
        </ScreenBoundary>
      )}
      {showWeb && (
        <ScreenBoundary name="Kreator stron" onBack={() => { setShowWeb(false); setWebContext(null); }}>
          <WebStudio onClose={() => { setShowWeb(false); setWebContext(null); }} initialContext={webContext} />
        </ScreenBoundary>
      )}
      {showGadgets && (
        <ScreenBoundary name="Narzędzia" onBack={() => setShowGadgets(false)}>
          <Gadgets onClose={() => setShowGadgets(false)} />
        </ScreenBoundary>
      )}
      {showHud && (
        <ScreenBoundary name="Wizja" onBack={() => setShowHud(false)}>
          <HudVision onClose={() => setShowHud(false)} />
        </ScreenBoundary>
      )}
      {isDesktop() && (
        <Suspense fallback={<span hidden />}>
          <OmniPilotHud />
        </Suspense>
      )}
      <GraceWindowBar />
      {pendingConsent && (
        <ScreenBoundary name="Autoryzacja" onBack={() => { pendingConsent.resolve({ allow: false, remember: false }); setPendingConsent(null); }}>
          <PermissionDialog
            req={pendingConsent.req}
            onDecision={(allow, remember) => {
              pendingConsent.resolve({ allow, remember });
              setPendingConsent(null);
            }}
          />
        </ScreenBoundary>
      )}
      {route.screen && (
        <WorkspaceBreadcrumbs
          screenId={route.screen}
          canBack={canGoBack(route)}
          onBack={goBack}
          onCloseToChat={() => dispatch({ type: "close" })}
        />
      )}
      <Suspense fallback={null}>
        <ModuleHelpDrawer
          open={Boolean(helpModuleId)}
          moduleId={helpModuleId || "chat"}
          statusContext={{
            hasBrain: hasUsableBrain(),
            isDesktop: isDesktop(),
            colabOnline: colabStatus.state === "online",
            gateLocked: !readinessSnap.isChatUnlocked,
            gateReason: readinessSnap.headline,
          }}
          onClose={() => setHelpModuleId(null)}
          onRunPrompt={(prompt) => {
            dispatch({ type: "close" });
            void handleSend(prompt);
          }}
          onOpenScreen={(id) => {
            if (id === "settings:interface") {
              dispatch({
                type: "open",
                screen: "settings",
                ctx: { tab: "interface", anchor: "set-adaptive-ui" } satisfies SettingsRouteContext,
              });
            } else {
              openScreen(id);
            }
          }}
          onOpenSplit={(tab) => toggleSplit(tab)}
        />
      </Suspense>
      <WorkspaceStatusBar
        activeScreen={route.screen}
        openWindowCount={openWindows.length}
        onOpenWindowManager={() => setShowWindowManager(true)}
        onOpenHelp={(id) => setHelpModuleId(id)}
      />
      <WindowManagerPopover
        open={showWindowManager}
        onClose={() => setShowWindowManager(false)}
        onOpenInCurrent={(id) => openScreen(id)}
      />
      <LiveDock />
      <PromptModal />
    </div>
  );
}
