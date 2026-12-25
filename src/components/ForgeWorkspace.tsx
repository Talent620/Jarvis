// === JARVIS FORGE — SOVEREIGN MATRIX WORKBENCH ===
// Modułowa architektura IDE (Command Header, Left Nav, Contextual Inspector, Operations Dock,
// Mission Control, Agent Fleet, Code Review Studio, Evidence Center, Evolution Center, Providers).
// Zachowuje 100% istniejącego silnika Forge (:3220), Omni IPC, limitu 0.00 PLN i kontraktów testów.
// 100% ES2019 safe.

import { useCallback, useEffect, useMemo, useState } from "react";
import "../styles/forgeSovereign.css";
import {
  Bell,
  Command,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  Square,
} from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import MatrixRainHeader from "./forge/MatrixRainHeader";
import ForgeMasterControl from "./forge/ForgeMasterControl";
import ForgeNavSidebar from "./forge/ForgeNavSidebar";
import ForgeContextualInspector from "./forge/ForgeContextualInspector";
import ForgeOperationsDock from "./forge/ForgeOperationsDock";
import ForgeCodeReviewStudio from "./forge/ForgeCodeReviewStudio";
import ForgeEvidenceCenter from "./forge/ForgeEvidenceCenter";
import ForgeEvolutionCenter from "./forge/ForgeEvolutionCenter";
import ForgeCommandPalette, { type ForgePaletteCommand } from "./forge/ForgeCommandPalette";
import ForgeConfirmDialog from "./forge/ForgeConfirmDialog";
import { ForgeFleetView, ForgeMissionsView } from "./forge/ForgeMissionsFleetView";
import ForgeProvidersView from "./forge/ForgeProvidersView";
import ForgeLiveCommandDeck from "./forge/ForgeLiveCommandDeck";
import ForgeProjectsView from "./forge/ForgeProjectsView";
import ForgeTopFuelBar from "./forge/ForgeTopFuelBar";
import ForgeQuotaDrawer from "./forge/ForgeQuotaDrawer";
import ForgeStatusStrip from "./forge/ForgeStatusStrip";
import ForgeSimpleCockpit from "./forge/ForgeSimpleCockpit";
import { useForgeQuotaHud } from "./forge/useForgeQuotaHud";
import { useForgeViewPrefs } from "./forge/useForgeViewPrefs";
import {
  applyForgeChangeCard,
  deleteForgeMemoryEntry,
  discardForgeChangeCard,
  fetchForgeBeaconStatus,
  fetchForgeChanges,
  listForgeMemoryEntries,
  pingAllForgeProvidersFree,
  resetForgeSafetyBreaker,
  revertForgeChangeCard,
  type ForgeBeaconStatus,
  type ForgeChangesSnapshot,
  type ForgeSecondBrainEntry,
} from "../lib/forgeQuotaClient";
import {
  DAEMON_STATUS_PL,
  ENGINE_CARDS,
  EXAMPLES,
  FREE_CREATION_PRESETS,
  isRunActive,
  LADDER_STAGES,
  normalizeMissionStatus,
  PHASE_LABEL,
  PRIVACY_POLICY_PL,
  STEP_ICON,
  type ForgeConfirmRequest,
  type ForgeDockTab,
  type ForgeInspectorMode,
  type ForgeNavSection,
  type ForgeNotificationItem,
  type ForgeUiScale,
  type ForgeWorkspacePreset,
} from "./forge/forgeTypes";
import { desktop, openForgeWindowOnPc } from "../lib/desktop";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import {
  captureContextSnapshot,
  listCachedFixes,
  saveCachedFix,
  setContextSnapshotMeta,
} from "../lib/contextSnapshotBuffer";
import {
  hasDesktopOmniBridge,
  omniInvoke,
  type CapabilityGapRecord,
  type ForgeBacklogRecord,
  type ForgeTraceBundle,
  type GenomeRuleRecord,
  type OpportunityCardRecord,
  type ShadowCapabilityRecord,
} from "../lib/omni/omniClient";
import {
  applyForgeDaemonJob,
  cancelForgeRun,
  connectForge,
  decideAutopilotRun,
  discardForgeDaemonJob,
  enqueueForgeDaemonJob,
  fetchDailyImproverStatus,
  runDailyImproverCycle,
  updateDailyImproverConfig,
  fetchNonstopQueueStatus,
  triggerNonstopSelfHeal,
  fetchRecentForgeCommits,
  revertForgeCommit,
  fetchApexRouterPreview,
  fetchForgeProjects,
  createForgeProject,
  addForgeProjectChecklistItem,
  verifyForgeProjectsNow,
  saveForgeProjectNotebook,
  saveForgeTaskNotebook,
  type ForgeSaveNotebookPayload,
  type ForgeSaveTaskNotebookPayload,
  fetchForgeWeakPoints,
  analyzeForgeWeakPointsNow,
  proposeForgeEvolutionIdea,
  updateForgeWeakPointsConfig,
  updateNonstopQueueConfig,
  enqueueNonstopCustomTask,
  triggerNonstopQueueTick,
  resetSkippedNonstopTasks,
  fetchForgeOllamaModels,
  updateForgeOllamaConfig,
  pullForgeOllamaModel,
  FALLBACK_FORGE_MODEL_CATALOG,
  getForgeGuardrails,
  getForgeHarnessesStatus,
  getForgeMemory,
  getForgeModelCatalog,
  getForgeProviders,
  getForgeRun,
  inspectForgeRepo,
  listForgeDaemonJobs,
  listForgeRuns,
  loginForgeHarness,
  pauseForgeRun,
  previewForgeModelRouteLocal,
  resumeForgeRun,
  rollbackForgeRunClient,
  routeForgeTaskModel,
  runForgeHarness,
  saveForgeGuardrails,
  saveForgeProviderKey,
  triggerForgeSupervisorReview,
  startAutopilotRun,
  subscribeForgeRun,
  type ForgeAccountInfo,
  type ForgeCliHarnessInfo,
  type ForgeCostPolicy,
  type ForgeDaemonJob,
  type ForgeDailyImproverFinding,
  type ForgeDailyImproverStatus,
  type ForgeNonstopQueueStatus,
  type ForgeRecentCommit,
  type ForgeApexPreview,
  type ApexRouterMode,
  type ForgeProjectsSnapshot,
  type ForgeProjectChecklistKind,
  type ForgeWeakPointsSnapshot,
  type ForgeOllamaModelsState,
  type ForgeGuardrailConfig,
  type ForgeHardwareProfile,
  type ForgeHarnessId,
  type ForgeHarnessMode,
  type ForgeHarnessRunResponse,
  type ForgeMemorySnapshot,
  type ForgeModelCatalogItem,
  type ForgeModelRouteResponse,
  type ForgeProviderStatus,
  type ForgeRepoInspectResponse,
  type ForgeRunState,
  type RepoPrivacyPolicy,
} from "../lib/forgeClient";

function normalizeBacklogFromCache(): ForgeBacklogRecord[] {
  return listCachedFixes().map((item, idx) => ({
    id: idx + 1,
    title: item.title,
    description: item.description,
    status: item.status,
    scarId: null,
    graphEntityId: null,
    snapshot: item.snapshot,
    worktreeId: null,
    traceId: null,
    createdAt: item.createdAt,
    updatedAt: item.createdAt,
  }));
}

function formatOpportunityPreviewDiff(opp: OpportunityCardRecord): string {
  if (opp.patchDiff) return opp.patchDiff;
  return [
    "<<<<<<< SEARCH",
    `// Plik: ${opp.sourceFile}`,
    `// Zidentyfikowany obszar (${opp.kind}): ${opp.title}`,
    "=======",
    `// Rekomendowany refaktoring (${opp.estimatedGain})`,
    `// Ryzyko: ${opp.riskLevel} · Metoda testu: ${opp.testMethod}`,
    ">>>>>>> REPLACE",
  ].join("\n");
}

function extractRepoBasename(fullPath: string): string {
  const clean = String(fullPath || "").replace(/[\\/]+$/, "");
  if (!clean) return "Workspace";
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

const VALID_NAV_SECTIONS: ForgeNavSection[] = [
  "overview", "projects", "missions", "fleet", "review", "evidence", "evolution", "providers",
];

function isValidNavSection(val: string): val is ForgeNavSection {
  return VALID_NAV_SECTIONS.indexOf(val as ForgeNavSection) !== -1;
}

export default function ForgeWorkspace({ onClose, standalone = false }: { onClose: () => void; standalone?: boolean }) {
  const [activeSection, setActiveSection] = usePersistentState<ForgeNavSection>("forge", "navSection", "overview");
  const [workspacePreset, setWorkspacePreset] = usePersistentState<ForgeWorkspacePreset>("forge", "preset", "engineering");
  const [uiScale, setUiScale] = usePersistentState<ForgeUiScale>("forge", "uiScale", "100");
  const [inspectorMode, setInspectorMode] = useState<ForgeInspectorMode>("mission");
  const [dockTab, setDockTab] = usePersistentState<ForgeDockTab>("forge", "dockTab", "terminal");
  const [dockMaximized, setDockMaximized] = useState<boolean>(false);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [notifyOpen, setNotifyOpen] = useState<boolean>(false);
  const [confirmRequest, setConfirmRequest] = useState<ForgeConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState<boolean>(false);

  const [centerTab, setCenterTab] = usePersistentState<"diff" | "plan" | "memory">("forge", "tab", "diff");
  const [evolutionTab, setEvolutionTab] = usePersistentState<"backlog" | "shadow" | "opportunity" | "daily_free">(
    "forge",
    "evolutionTab",
    "backlog",
  );
  const [dailyImproverStatus, setDailyImproverStatus] = useState<ForgeDailyImproverStatus | null>(null);
  const [runningDailyImprover, setRunningDailyImprover] = useState<boolean>(false);
  const [nonstopStatus, setNonstopStatus] = useState<ForgeNonstopQueueStatus | null>(null);
  const [nonstopBusy, setNonstopBusy] = useState<boolean>(false);
  const [nonstopFormOpen, setNonstopFormOpen] = useState<boolean>(false);
  const [nonstopTitle, setNonstopTitle] = useState<string>("");
  const [nonstopPrompt, setNonstopPrompt] = useState<string>("");
  const [fullAutonomy, setFullAutonomy] = usePersistentState<boolean>("forge", "fullAutonomy", true);
  const [ollamaState, setOllamaState] = useState<ForgeOllamaModelsState | null>(null);
  const [ollamaBusy, setOllamaBusy] = useState<boolean>(false);
  const [savingApiKey, setSavingApiKey] = useState<boolean>(false);
  const [supervisorBusy, setSupervisorBusy] = useState<boolean>(false);
  const [selfHealBusy, setSelfHealBusy] = useState<boolean>(false);
  const [recentCommits, setRecentCommits] = useState<ForgeRecentCommit[]>([]);
  const [projectsSnapshot, setProjectsSnapshot] = useState<ForgeProjectsSnapshot | null>(null);
  const [projectsBusy, setProjectsBusy] = useState(false);
  const [verifyingProjectId, setVerifyingProjectId] = useState("");
  const [missionsSubTab, setMissionsSubTab] = useState<"list" | "weakpoints">("list");
  const [weakPointsSnapshot, setWeakPointsSnapshot] = useState<ForgeWeakPointsSnapshot | null>(null);
  const [weakPointsBusy, setWeakPointsBusy] = useState(false);
  const [selectedCommitSha, setSelectedCommitSha] = useState<string>("");
  const [revertingSha, setRevertingSha] = useState<string>("");
  const [apexRouterEnabled, setApexRouterEnabled] = usePersistentState<boolean>("forge", "apexRouterEnabled", false);
  const [apexMode, setApexMode] = usePersistentState<ApexRouterMode>("forge", "apexMode", "ultra_codex");
  const [apexBudgetUsd, setApexBudgetUsd] = usePersistentState<number>("forge", "apexBudgetUsd", 2);
  const [apexPreview, setApexPreview] = useState<ForgeApexPreview | null>(null);
  const [matrixTheme, setMatrixTheme] = usePersistentState<boolean>("forge", "matrixTheme", true);
  const [rainPaused, setRainPaused] = usePersistentState<boolean>("forge", "rainPaused", false);
  const [selectedEngine, setSelectedEngine] = usePersistentState<ForgeHarnessId>("forge", "engine", "forge_free_mesh");
  const [engineMode, setEngineMode] = useState<ForgeHarnessMode>("write");
  const [agyModel, setAgyModel] = useState<string>("gemini-4-neon-high");
  const [autoRouterEnabled, setAutoRouterEnabled] = usePersistentState<boolean>("forge", "autoRouter", true);
  const [preferZeroCostRouter, setPreferZeroCostRouter] = usePersistentState<boolean>("forge", "preferZeroCostRouter", false);
  const [showModelGuide, setShowModelGuide] = useState<boolean>(false);
  const [modelGuideFilter, setModelGuideFilter] = useState<"all" | "free" | "ultra" | "fast" | "deep" | "review">("all");
  const [modelCatalog, setModelCatalog] = useState<ForgeModelCatalogItem[]>(FALLBACK_FORGE_MODEL_CATALOG);
  const [liveRoute, setLiveRoute] = useState<ForgeModelRouteResponse>(() => previewForgeModelRouteLocal("", false));
  const [showAccounts, setShowAccounts] = useState<boolean>(false);
  const [showGuardrails, setShowGuardrails] = useState<boolean>(false);

  const [harnesses, setHarnesses] = useState<ForgeCliHarnessInfo[]>([]);
  const [accounts, setAccounts] = useState<ForgeAccountInfo[]>([]);
  const [checkingAccounts, setCheckingAccounts] = useState<boolean>(false);
  const [harnessResult, setHarnessResult] = useState<ForgeHarnessRunResponse | null>(null);
  const [harnessRunning, setHarnessRunning] = useState<boolean>(false);
  const [loggingInId, setLoggingInId] = useState<string>("");
  const [guardrails, setGuardrails] = useState<ForgeGuardrailConfig | null>(null);
  const [customGuardText, setCustomGuardText] = useState<string>("");
  const [savingGuards, setSavingGuards] = useState<boolean>(false);
  const [daemonJobs, setDaemonJobs] = useState<ForgeDaemonJob[]>([]);
  const [enqueuingBg, setEnqueuingBg] = useState<boolean>(false);
  const [connected, setConnected] = useState(false);
  const [connError, setConnError] = useState("");
  const [repoPath, setRepoPath] = usePersistentState("forge", "repoPath", "");
  const quotaHud = useForgeQuotaHud({ connected, repoPath });
  const toggleQuotaDrawer = useCallback(() => {
    quotaHud.setDrawerOpen((v) => !v);
  }, [quotaHud]);
  const viewPrefs = useForgeViewPrefs({ onToggleQuotaDrawer: toggleQuotaDrawer });
  const [beacon, setBeacon] = useState<ForgeBeaconStatus | null>(null);
  const [changesSnapshot, setChangesSnapshot] = useState<ForgeChangesSnapshot | null>(null);
  const [memoryEntries, setMemoryEntries] = useState<ForgeSecondBrainEntry[]>([]);
  const [pingResults, setPingResults] = useState<Array<{ id: string; label: string; ok: boolean; detailPl: string }>>([]);
  const [repoInspect, setRepoInspect] = useState<ForgeRepoInspectResponse | null>(null);
  const [goal, setGoal] = usePersistentState("forge", "goal", "");
  const [costPolicy, setCostPolicy] = useState<ForgeCostPolicy>("zero_cost");

  const [launching, setLaunching] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [hardware, setHardware] = useState<ForgeHardwareProfile | null>(null);
  const [providers, setProviders] = useState<ForgeProviderStatus[]>([]);
  const [memory, setMemory] = useState<ForgeMemorySnapshot | null>(null);
  const [runs, setRuns] = useState<ForgeRunState[]>([]);
  const [activeRun, setActiveRun] = useState<ForgeRunState | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string>("");
  const [showAttempts, setShowAttempts] = useState(false);
  const [notice, setNotice] = useState("");

  // Stan Omni IPC
  const [traces, setTraces] = useState<ForgeTraceBundle[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState<string>("");
  const [activeTraceBundle, setActiveTraceBundle] = useState<ForgeTraceBundle | null>(null);
  const [selectedLadderId, setSelectedLadderId] = useState<string>("zakres");
  const [errorsOnlyFilter, setErrorsOnlyFilter] = useState<boolean>(false);

  const [diffOverride, setDiffOverride] = useState<{
    label: string;
    content: string;
    worktreePath?: string;
    files?: Array<{ path: string; content: string }>;
    patchMode?: "HOT_SWAP_READY" | "READY_TO_APPLY";
    daemonJobId?: string;
  } | null>(null);
  const [applyingPatch, setApplyingPatch] = useState(false);

  const [fixInput, setFixInput] = useState("");
  const [backlogItems, setBacklogItems] = useState<ForgeBacklogRecord[]>(() => normalizeBacklogFromCache());
  const [gapsList, setGapsList] = useState<CapabilityGapRecord[]>([]);
  const [genomeRules, setGenomeRules] = useState<GenomeRuleRecord[]>([]);
  const [shadowCards, setShadowCards] = useState<ShadowCapabilityRecord[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityCardRecord[]>([]);
  const [rejectedByCriticCount, setRejectedByCriticCount] = useState<number>(0);
  const [scanningOpps, setScanningOpps] = useState<boolean>(false);

  useEffect(() => {
    setDirty("forge", Boolean(goal.trim() || fixInput.trim()));
  }, [goal, fixInput]);

  useEffect(() => {
    setContextSnapshotMeta({ activeView: "forge" });
  }, []);

  // Bezpieczny listener nawigacji z głównego procesu Electrona (ponowne otwarcie istniejącego okna z sekcją)
  useEffect(() => {
    const d = desktop();
    if (!d || !d.onForgeNavigate) return;
    return d.onForgeNavigate(({ section }) => {
      if (isValidNavSection(section)) {
        setActiveSection(section);
      }
    });
  }, [setActiveSection]);

  const applyPreset = useCallback((preset: ForgeWorkspacePreset) => {
    setWorkspacePreset(preset);
    if (typeof window === "undefined") return;
    const patch = preset === "focus"
      ? { leftCollapsed: true, rightCollapsed: true, bottomCollapsed: true }
      : preset === "monitoring"
        ? { leftCollapsed: false, rightCollapsed: false, bottomCollapsed: false }
        : { leftCollapsed: false, rightCollapsed: false, bottomCollapsed: true };
    window.dispatchEvent(new CustomEvent("jarvis:pane-preset", { detail: { moduleId: "forge", patch } }));
    if (preset === "monitoring") {
      setActiveSection("missions");
      setDockTab("logs");
    } else if (preset === "engineering") {
      setDockTab("terminal");
    }
  }, [setWorkspacePreset, setActiveSection, setDockTab]);

  // Skróty klawiaturowe Forge Workbench (Ctrl+Shift+P, Ctrl+B, Ctrl+J, Esc)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const key = String(e.key || "").toLowerCase();
      if (ctrlOrMeta && e.shiftKey && key === "p") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (ctrlOrMeta && !e.shiftKey && !e.altKey && key === "b") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("jarvis:pane-toggle", { detail: { moduleId: "forge", side: "left" } }));
      } else if (ctrlOrMeta && !e.shiftKey && !e.altKey && key === "j") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("jarvis:pane-toggle", { detail: { moduleId: "forge", side: "bottom" } }));
      } else if (e.key === "Escape") {
        if (notifyOpen) setNotifyOpen(false);
        if (dockMaximized) setDockMaximized(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [notifyOpen, dockMaximized]);

  const refreshOmniCockpit = useCallback(async () => {
    if (!hasDesktopOmniBridge()) {
      setBacklogItems(normalizeBacklogFromCache());
      return;
    }
    const [trRes, blRes, gapsRes, genRes, shRes, oppRes] = await Promise.all([
      omniInvoke<ForgeTraceBundle[]>("forge.listTraces", { limit: 20 }),
      omniInvoke<ForgeBacklogRecord[]>("forge.listBacklog", { limit: 50 }),
      omniInvoke<CapabilityGapRecord[]>("gaps.listGaps", { limit: 20 }),
      omniInvoke<GenomeRuleRecord[]>("gaps.genome", { limit: 15 }),
      omniInvoke<ShadowCapabilityRecord[]>("gaps.listShadow", { limit: 20 }),
      omniInvoke<{ opportunities?: OpportunityCardRecord[]; rejectedByCritic?: unknown[] }>("opportunity.scan", { maxOpportunities: 12 }),
    ]);

    if (trRes.ok && Array.isArray(trRes.result)) {
      setTraces(trRes.result);
      const firstId = trRes.result[0]?.traceId || "";
      setSelectedTraceId((cur) => {
        if (cur && trRes.result?.some((t) => t.traceId === cur)) return cur;
        return firstId;
      });
    }
    if (blRes.ok && Array.isArray(blRes.result)) setBacklogItems(blRes.result);
    else setBacklogItems(normalizeBacklogFromCache());
    if (gapsRes.ok && Array.isArray(gapsRes.result)) setGapsList(gapsRes.result);
    if (genRes.ok && Array.isArray(genRes.result)) setGenomeRules(genRes.result);
    if (shRes.ok && Array.isArray(shRes.result)) setShadowCards(shRes.result);
    if (oppRes.ok && oppRes.result) {
      setOpportunities(Array.isArray(oppRes.result.opportunities) ? oppRes.result.opportunities : []);
      setRejectedByCriticCount(Array.isArray(oppRes.result.rejectedByCritic) ? oppRes.result.rejectedByCritic.length : 0);
    }
  }, []);

  useEffect(() => {
    if (!selectedTraceId) {
      setActiveTraceBundle(null);
      return;
    }
    const localMatch = traces.find((t) => t.traceId === selectedTraceId) || null;
    if (!hasDesktopOmniBridge()) {
      setActiveTraceBundle(localMatch);
      return;
    }
    let cancelled = false;
    void omniInvoke<ForgeTraceBundle>("forge.queryTrace", { traceId: selectedTraceId }).then((res) => {
      if (!cancelled) setActiveTraceBundle(res.ok && res.result ? res.result : localMatch);
    });
    return () => { cancelled = true; };
  }, [selectedTraceId, traces]);

  const refreshState = useCallback(async (targetRepo?: string, policy: ForgeCostPolicy = costPolicy) => {
    void refreshOmniCockpit();
    try {
      const sess = await connectForge();
      setConnected(true);
      setConnError("");
      const resolvedRepo = (targetRepo ?? repoPath) || sess.defaultRepoRoot;
      if (!repoPath && resolvedRepo) setRepoPath(resolvedRepo);

      const [provRes, runsRes, memRes, hRes, gRes, dRes, catRes, inspectRes] = await Promise.all([
        getForgeProviders(policy, resolvedRepo),
        listForgeRuns(resolvedRepo),
        getForgeMemory(resolvedRepo),
        getForgeHarnessesStatus(resolvedRepo).catch(() => null),
        getForgeGuardrails(resolvedRepo).catch(() => null),
        listForgeDaemonJobs().catch(() => null),
        getForgeModelCatalog().catch(() => null),
        inspectForgeRepo(resolvedRepo).catch(() => null),
      ]);
      setHardware(provRes.hardware);
      setProviders(provRes.providers);
      setRuns(runsRes.runs);
      setMemory(memRes.memory);
      if (inspectRes) setRepoInspect(inspectRes);
      if (hRes && hRes.ok) {
        setHarnesses(hRes.harnesses || []);
        setAccounts(hRes.accounts || []);
      }
      if (gRes && gRes.ok && gRes.config) {
        setGuardrails(gRes.config);
        setCustomGuardText(gRes.config.customPromptText || "");
      }
      if (dRes && dRes.ok) setDaemonJobs(dRes.jobs || []);
      void fetchDailyImproverStatus(repoPath || undefined).then((st) => {
        if (st && st.ok) setDailyImproverStatus(st);
      }).catch(() => {});
      void fetchNonstopQueueStatus(repoPath || undefined).then((st) => {
        if (st && st.ok) setNonstopStatus(st);
      }).catch(() => {});
      void fetchForgeOllamaModels(false).then((st) => {
        if (st && st.ok) setOllamaState(st);
      }).catch(() => {});
      if (catRes && catRes.ok && Array.isArray(catRes.catalog) && catRes.catalog.length > 0) {
        setModelCatalog(catRes.catalog);
      }
      setActiveRun((cur) => {
        if (cur) {
          const updated = runsRes.runs.find((r) => r.id === cur.id);
          return updated || cur;
        }
        return runsRes.runs[0] || null;
      });
    } catch (e) {
      setConnected(false);
      setConnError(e instanceof Error ? e.message : "Nie można połączyć z lokalnym serwerem JARVIS Forge.");
    }
  }, [costPolicy, repoPath, setRepoPath, refreshOmniCockpit]);

  useEffect(() => {
    void refreshState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeRunId = activeRun?.id;
  const activeRunRepo = activeRun?.repoRoot;
  const activeRunStatus = activeRun?.status;

  useEffect(() => {
    if (!connected || !activeRunId || !isRunActive(activeRunStatus)) return;
    const unsub = subscribeForgeRun(activeRunId, activeRunRepo, (nextState) => {
      setActiveRun(nextState);
      setRuns((prev) => [nextState, ...prev.filter((r) => r.id !== nextState.id)]);
    });
    const timer = setInterval(() => {
      void getForgeRun(activeRunId, activeRunRepo)
        .then((r) => {
          setActiveRun(r.run);
          setRuns((prev) => [r.run, ...prev.filter((item) => item.id !== r.run.id)]);
          if (!isRunActive(r.run.status)) {
            void getForgeMemory(r.run.repoRoot).then((m) => setMemory(m.memory)).catch(() => {});
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [connected, activeRunId, activeRunRepo, activeRunStatus]);

  const readyCount = providers.filter((p) => p.status === "ready").length;
  const harnessesReadyCount = harnesses.filter((h) => h.status === "ready").length;
  const accountsConnectedCount = accounts.filter((a) => a.connected).length;
  const activeGuardRulesCount = guardrails ? guardrails.rules.filter((r) => r.enabled).length : 5;
  const daemonReadyCount = daemonJobs.filter((j) => j.status === "READY_TO_APPLY").length;
  const daemonRunningCount = daemonJobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").length;
  const cfProvider = providers.find((p) => p.id === "cloudflare");
  const nvProvider = providers.find((p) => p.id === "nvidia");

  useEffect(() => {
    if (!connected || daemonRunningCount === 0) return;
    const t = setInterval(() => {
      void listForgeDaemonJobs()
        .then((r) => { if (r && r.ok) setDaemonJobs(r.jobs || []); })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [connected, daemonRunningCount]);

  useEffect(() => {
    if (!connected) return;
    void fetchRecentForgeCommits(8).then((r) => {
      if (r && r.ok) setRecentCommits(r.commits || []);
    }).catch(() => {});
    void fetchForgeProjects().then((snap) => {
      if (snap && snap.ok) setProjectsSnapshot(snap);
    }).catch(() => {});
    void fetchForgeWeakPoints().then((wp) => {
      if (wp && wp.ok) setWeakPointsSnapshot(wp);
    }).catch(() => {});
  }, [connected, nonstopStatus?.lastCommitSha, nonstopStatus?.counts?.completed]);

  useEffect(() => {
    if (!connected || !apexRouterEnabled) return;
    let cancelled = false;
    void fetchApexRouterPreview({ goal, mode: apexMode, budgetCapUsd: apexBudgetUsd }).then((p) => {
      if (!cancelled && p && p.ok) setApexPreview(p);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [connected, apexRouterEnabled, apexMode, apexBudgetUsd, goal]);

  useEffect(() => {
    if (!connected || !nonstopStatus?.config?.enabled) return;
    const pollMs = nonstopStatus?.queueState === "RUNNING" ? 3500 : 8000;
    const t = setInterval(() => {
      void fetchNonstopQueueStatus(repoPath || undefined)
        .then((st) => { if (st && st.ok) setNonstopStatus(st); })
        .catch(() => {});
    }, pollMs);
    return () => clearInterval(t);
  }, [connected, nonstopStatus?.config?.enabled, nonstopStatus?.queueState, repoPath]);

  useEffect(() => {
    const local = previewForgeModelRouteLocal(goal, preferZeroCostRouter);
    setLiveRoute(local);
    if (!connected || goal.trim().length < 6) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void routeForgeTaskModel({
        goal: goal.trim(),
        preferZeroCost: preferZeroCostRouter,
        repoPath: repoPath.trim() || undefined,
      }).then((res) => {
        if (!cancelled && res && res.ok) setLiveRoute(res);
      }).catch(() => {});
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [goal, preferZeroCostRouter, connected, repoPath]);

  const filteredModelCatalog = useMemo(() => {
    return modelCatalog.filter((item) => {
      if (modelGuideFilter === "all") return true;
      if (modelGuideFilter === "free") return item.zeroCostStrict;
      if (modelGuideFilter === "ultra") return !item.zeroCostStrict && item.engine !== "arena";
      if (modelGuideFilter === "fast") return item.speedTier === "instant";
      if (modelGuideFilter === "deep") return item.complexityFit === "hard" || item.complexityFit === "medium_hard";
      if (modelGuideFilter === "review") return item.engine === "codex" || item.engine === "arena" || item.id === "forge_free_autopilot";
      return true;
    });
  }, [modelCatalog, modelGuideFilter]);

  // Realne powiadomienia sesji (bez wymyślonych wpisów)
  const notifications = useMemo<ForgeNotificationItem[]>(() => {
    const items: ForgeNotificationItem[] = [];
    if (connError) {
      items.push({ id: "conn-err", severity: "warn", title: "Serwer Forge offline", detail: connError, at: "" });
    }
    if (activeRun && activeRun.status === "waiting_approval") {
      items.push({
        id: `appr-${activeRun.id}`,
        severity: "warn",
        title: "Wymagana Twoja decyzja",
        detail: activeRun.pendingDecision?.title || activeRun.goal,
        at: "",
      });
    }
    for (const j of daemonJobs) {
      if (j.status === "READY_TO_APPLY") {
        items.push({
          id: `ready-${j.id}`,
          severity: "ok",
          title: "Gotowa łatka Git worktree",
          detail: `${j.goal} (${j.changedFiles.length} plik.)`,
          at: j.updatedAt.slice(11, 19),
        });
      } else if (j.status === "QUARANTINED_SAFE" || j.status === "FAILED") {
        items.push({
          id: `err-${j.id}`,
          severity: "error",
          title: j.status === "QUARANTINED_SAFE" ? "Kwarantanna bezpieczeństwa" : "Błąd zadania w tle",
          detail: j.error || j.goal,
          at: j.updatedAt.slice(11, 19),
        });
      }
    }
    if (notice) {
      items.push({ id: "last-notice", severity: "info", title: "Ostatnie zdarzenie", detail: notice, at: "" });
    }
    return items.slice(0, 12);
  }, [connError, activeRun, daemonJobs, notice]);

  const executeConfirmedAction = async () => {
    if (!confirmRequest || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirmRequest.onConfirm();
    } finally {
      setConfirmBusy(false);
      setConfirmRequest(null);
    }
  };

  const handleSaveGuardrails = async (patch: {
    enabledRuleIds?: string[];
    customPromptText?: string;
    repoPrivacyPolicy?: RepoPrivacyPolicy;
  }) => {
    setSavingGuards(true);
    try {
      const res = await saveForgeGuardrails({ repoPath: repoPath || undefined, ...patch });
      if (res.ok && res.config) {
        setGuardrails(res.config);
        setCustomGuardText(res.config.customPromptText || "");
        setNotice("Zapisano Stałe Prompty Ochronne i politykę prywatności.");
        void getForgeProviders(costPolicy, repoPath || undefined)
          .then((p) => setProviders(p.providers))
          .catch(() => {});
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się zapisać reguł ochronnych.");
    } finally {
      setSavingGuards(false);
    }
  };

  const handlePickCatalogModel = (item: ForgeModelCatalogItem) => {
    setAutoRouterEnabled(false);
    setSelectedEngine(item.engine);
    if (item.agyModel) setAgyModel(item.agyModel);
    if (item.engine === "codex") setEngineMode("review");
    else if (item.engine === "arena") setEngineMode("read_only");
    else setEngineMode("write");
    setInspectorMode("agent");
    setNotice(`Wybrano ręcznie: ${item.shortLabel} (${item.costBadge}).`);
  };

  const handleEnqueueBackground = async () => {
    const g = goal.trim();
    if (!g || enqueuingBg) return;
    setEnqueuingBg(true);
    setNotice("");
    try {
      const manualEng = selectedEngine === "forge_free_mesh" || selectedEngine === "arena" ? "opencode" : selectedEngine;
      const res = await enqueueForgeDaemonJob({
        goal: g,
        engine: autoRouterEnabled ? "auto" : manualEng,
        agyModel: !autoRouterEnabled && (manualEng === "antigravity" || manualEng === "claude_ultra") ? agyModel : undefined,
        preferZeroCost: preferZeroCostRouter,
        repoPath: repoPath.trim() || undefined,
      });
      if (res.ok && res.job) {
        setDaemonJobs((prev) => [res.job!, ...prev]);
        setGoal("");
        const chosenLabel = res.routed ? res.routed.shortLabel : (res.job.activeEngine || res.job.requestedEngine);
        setNotice(`Dodano zadanie w tle (${chosenLabel}) w izolowanym Git worktree — główne repo jest w 100% bezpieczne.`);
      } else {
        setNotice(res.error || "Nie udało się dodać zadania do kolejki tła.");
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Błąd kolejki tła.");
    } finally {
      setEnqueuingBg(false);
    }
  };

  const handleDaemonApplyConfirmed = async (jobId: string) => {
    try {
      const res = await applyForgeDaemonJob(jobId);
      if (res.ok) {
        setNotice(`Zastosowano zmiany z worktree (${res.appliedCount || 0} plik(ów)).`);
        setDiffOverride((cur) => (cur?.daemonJobId === jobId ? null : cur));
      } else {
        setNotice(res.error || "Nie udało się zastosować zmian.");
      }
      const list = await listForgeDaemonJobs().catch(() => null);
      if (list && list.ok) setDaemonJobs(list.jobs || []);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Błąd stosowania łatki.");
    }
  };

  const requestApplyDaemonJob = (jobId: string) => {
    const job = daemonJobs.find((j) => j.id === jobId);
    setConfirmRequest({
      id: `apply-${jobId}`,
      title: "Zastosować zmiany z Git Worktree?",
      message: `Operacja zapisze ${job?.changedFiles.length || 0} zmodyfikowanych plików z izolowanego worktree (${jobId}) bezpośrednio do głównego repozytorium.`,
      confirmLabel: "Zastosuj zmiany",
      onConfirm: () => handleDaemonApplyConfirmed(jobId),
    });
  };

  const handleDaemonDiscard = async (jobId: string) => {
    try {
      await discardForgeDaemonJob(jobId);
      setNotice("Odrzucono zadanie — izolowane worktree zostało posprzątane.");
      setDiffOverride((cur) => (cur?.daemonJobId === jobId ? null : cur));
      const list = await listForgeDaemonJobs().catch(() => null);
      if (list && list.ok) setDaemonJobs(list.jobs || []);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Błąd odrzucania zadania.");
    }
  };

  const handleOpenStandaloneWindow = async () => {
    const res = await openForgeWindowOnPc({ section: activeSection });
    if (res.ok) {
      setNotice(res.reused ? "Przywrócono istniejące okno Jarvis Forge Workbench." : "Otwarto Jarvis Forge w osobnym oknie Workbench.");
    } else {
      setNotice(res.error || "Nie udało się otworzyć osobnego okna.");
    }
  };

  const handleVerifyAccounts = async () => {
    setCheckingAccounts(true);
    setShowAccounts(true);
    try {
      await refreshState(repoPath, costPolicy);
      const hRes = await getForgeHarnessesStatus(repoPath || undefined).catch(() => null);
      if (hRes && hRes.ok) {
        setHarnesses(hRes.harnesses || []);
        setAccounts(hRes.accounts || []);
        setNotice(
          `Zweryfikowano konta: ${hRes.summary.accountsConnected}/${hRes.summary.accountsTotal} połączone, ` +
          `${hRes.summary.harnessesReady}/${hRes.summary.harnessesTotal} silniki CLI gotowe.`,
        );
      } else {
        setNotice("Nie udało się odpytać statusu kont — uruchom lub połącz serwer Forge (:3220).");
      }
    } finally {
      setCheckingAccounts(false);
    }
  };

  const handleLoginHarness = async (harnessId: string) => {
    if (loggingInId) return;
    setLoggingInId(harnessId);
    setNotice("");
    try {
      const res = await loginForgeHarness(harnessId);
      setNotice(res.message || res.error || "Otwarto logowanie.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się otworzyć terminala logowania.");
    } finally {
      setLoggingInId("");
    }
  };

  const handleLaunch = async (overrideGoal?: string) => {
    const g = (overrideGoal ?? goal).trim();
    const activeRoute = autoRouterEnabled ? previewForgeModelRouteLocal(g, preferZeroCostRouter) : null;
    const effectiveEngine: ForgeHarnessId = autoRouterEnabled && liveRoute && !overrideGoal
      ? liveRoute.recommended.engine
      : (activeRoute ? activeRoute.recommended.engine : selectedEngine);
    const effectiveMode: ForgeHarnessMode = autoRouterEnabled && liveRoute && !overrideGoal
      ? liveRoute.recommended.mode
      : (activeRoute ? activeRoute.recommended.mode : engineMode);
    const effectiveAgyModel: string | undefined = autoRouterEnabled
      ? ((activeRoute && activeRoute.recommended.agyModel) || liveRoute.recommended.agyModel || agyModel)
      : agyModel;
    const effectivePolicy: ForgeCostPolicy = autoRouterEnabled && preferZeroCostRouter ? "zero_cost" : costPolicy;

    if ((!g && !(effectiveEngine === "codex" && effectiveMode === "review")) || launching || harnessRunning) return;
    if (overrideGoal) setGoal(overrideGoal);

    if (effectiveEngine !== "forge_free_mesh") {
      setHarnessRunning(true);
      setHarnessResult(null);
      setNotice("");
      try {
        const res = await runForgeHarness({
          harnessId: effectiveEngine,
          prompt: g || "Przeprowadź code review ostatnich zmian Git.",
          repoPath: repoPath.trim() || undefined,
          mode: effectiveEngine === "arena" ? "read_only" : effectiveMode,
          effort: "medium",
          agyModel: effectiveEngine === "antigravity" || effectiveEngine === "claude_ultra" ? effectiveAgyModel : undefined,
          isolateInWorktree: true,
        });
        setHarnessResult(res);
        setDockTab("terminal");
        if (res.gitDiff && res.gitDiff.trim()) {
          setDiffOverride({
            label: `${res.resolvedEngine || effectiveEngine} — zmiany robocze`,
            content: res.gitDiff,
            patchMode: "READY_TO_APPLY",
          });
        }
        setNotice(res.ok ? `Silnik ${res.resolvedEngine || effectiveEngine} zakończył pracę.` : (res.error || res.stderr || `Silnik ${effectiveEngine} zakończył z błędem.`));
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "Nie udało się uruchomić wybranego silnika CLI.");
      } finally {
        setHarnessRunning(false);
      }
      return;
    }

    setLaunching(true);
    setNotice("");
    try {
      const isPaidApex = apexRouterEnabled && apexMode === "paid_cloud";
      const isCompetitiveApex = apexRouterEnabled && apexMode === "competitive_dual";
      const started = await startAutopilotRun({
        goal: g,
        repoPath: repoPath.trim() || undefined,
        costPolicy: isPaidApex ? "allow_paid" : effectivePolicy,
        userApprovedPaid: isPaidApex,
        allowCompetitive: isCompetitiveApex,
        fullAutonomy,
      });
      if (started.run) {
        setActiveRun(started.run);
        setRuns((prev) => [started.run as ForgeRunState, ...prev.filter((r) => r.id !== started.run?.id)]);
      } else if (started.runId) {
        const fetched = await getForgeRun(started.runId, repoPath.trim() || undefined);
        setActiveRun(fetched.run);
      }
      if (started.status === "waiting_approval") {
        setNotice("Autopilot zatrzymał misję przed wykonaniem — sprawdź kartę decyzji.");
      } else if (started.status === "blocked") {
        setNotice("Brak dostępnego darmowego modelu (0 USD). Jarvis nie uruchomił płatnego API.");
      }
      setCenterTab("diff");
      setInspectorMode("mission");
      setGoal("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się uruchomić Autopilota.");
    } finally {
      setLaunching(false);
    }
  };

  const handleDecision = async (decision: "approve" | "reject") => {
    if (!activeRun || deciding) return;
    setDeciding(true);
    setNotice("");
    try {
      const res = await decideAutopilotRun({
        runId: activeRun.id,
        decision,
        repoPath: activeRun.repoRoot,
        costPolicy,
      });
      if (res.run) {
        setActiveRun(res.run);
        setRuns((prev) => [res.run as ForgeRunState, ...prev.filter((r) => r.id !== res.run?.id)]);
      } else {
        const fetched = await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null);
        if (fetched) {
          const next = decision === "approve" && !isRunActive(fetched.run.status) && fetched.run.status === "waiting_approval"
            ? { ...fetched.run, status: "queued" as const, phase: "queued", verdict: null, pendingDecision: null }
            : fetched.run;
          setActiveRun(next);
          setRuns((prev) => [next, ...prev.filter((r) => r.id !== next.id)]);
        } else if (decision === "approve") {
          setActiveRun((cur) => (cur ? { ...cur, status: "queued", phase: "queued", verdict: null, pendingDecision: null } : cur));
        }
      }
      setNotice(decision === "approve" ? "Zatwierdzono — Autopilot wznawia wykonanie." : "Odrzucono — zadanie zablokowano bez zmian.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się zapisać decyzji.");
    } finally {
      setDeciding(false);
    }
  };

  const handlePause = async () => {
    if (!activeRun) return;
    try {
      await pauseForgeRun(activeRun.id, activeRun.repoRoot);
      setNotice("Zlecono wstrzymanie — bieżący krok zapisze checkpoint.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się zlecić wstrzymania zadania.");
    }
  };

  const handleCancel = async () => {
    if (!activeRun) return;
    try {
      await cancelForgeRun(activeRun.id, activeRun.repoRoot);
      setNotice("Wysłano sygnał przerwania (Kill-Switch).");
      const updated = await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null);
      if (updated) {
        setActiveRun(updated.run);
        setRuns((prev) => [updated.run, ...prev.filter((r) => r.id !== updated.run.id)]);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się przerwać zadania.");
    }
  };

  const handleResume = async () => {
    if (!activeRun) return;
    setNotice("Wznawiam zadanie od ostatniego checkpointu…");
    try {
      const res = await resumeForgeRun(activeRun.id, activeRun.repoRoot, costPolicy);
      const next = res.run || (await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null))?.run;
      const effective: ForgeRunState = next
        ? (isRunActive(next.status) || next.status === "completed" || next.status === "failed"
          ? next
          : { ...next, status: "queued", phase: "queued", verdict: null, pendingDecision: null, pauseReason: null })
        : { ...activeRun, status: "queued", phase: "queued", verdict: null, pendingDecision: null, pauseReason: null };
      setActiveRun(effective);
      setRuns((prev) => [effective, ...prev.filter((r) => r.id !== effective.id)]);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się wznowić zadania.");
    }
  };

  const performRollbackRun = async (targetRun: ForgeRunState) => {
    try {
      const res = await rollbackForgeRunClient(targetRun.id, targetRun.repoRoot);
      setNotice(`Wycofano zmiany: przywrócono ${res.rollback.restoredCount} plik(ów).`);
      const updated = await getForgeRun(targetRun.id, targetRun.repoRoot).catch(() => null);
      if (updated) {
        setActiveRun(updated.run);
        setRuns((prev) => [updated.run, ...prev.filter((r) => r.id !== updated.run.id)]);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się wycofać zmian.");
    }
  };

  const requestRollback = (target?: ForgeRunState) => {
    if (!target && diffOverride && !activeRun) {
      setDiffOverride(null);
      setNotice("Zamknięto podgląd łatki w inspektorze.");
      return;
    }
    const run = target || activeRun;
    if (!run) {
      setDiffOverride(null);
      return;
    }
    setConfirmRequest({
      id: `rb-${run.id}`,
      title: "Cofnąć wszystkie zmiany misji?",
      message: `Rollback przywróci ${run.modifiedFiles.length} plik(ów) z checkpointu misji ${run.id}.`,
      confirmLabel: "Cofnij zmiany",
      danger: true,
      onConfirm: () => performRollbackRun(run),
    });
  };

  const handleCaptureFixSubmit = async () => {
    const text = fixInput.trim();
    if (!text) return;
    const clean = text.replace(/^\/fix\s+/i, "").replace(/^(?:zapisz\s+(?:w\s+)?)?do\s+poprawy\s*[:-]?\s*/i, "").trim() || text;
    const snapshot = captureContextSnapshot();
    saveCachedFix(clean, snapshot);
    setFixInput("");
    if (hasDesktopOmniBridge()) {
      const res = await omniInvoke<{ id?: number }>("forge.captureFix", { description: clean, snapshot });
      if (res.ok) {
        setNotice(`Zapisano do poprawy (0 tokenów, ${res.rttMs} ms) i wyeksportowano FORGE_BACKLOG.md.`);
        await refreshOmniCockpit();
        return;
      }
    }
    setBacklogItems(normalizeBacklogFromCache());
    setNotice("Zapisano do poprawy w lokalnym buforze snapshotu.");
  };

  const handleShadowFeedback = async (shadowId: string, approved: boolean) => {
    const res = await omniInvoke<ShadowCapabilityRecord>("gaps.feedback", { id: shadowId, approved });
    if (res.ok && res.result) {
      setShadowCards((prev) => prev.map((c) => (c.id === shadowId ? res.result! : c)));
      setNotice(
        res.result.status === "INSTANT_REFLEX"
          ? `Umiejętność „${res.result.title}” osiągnęła 5/5 i awansowała do Instant Reflex!`
          : approved
            ? `Zatwierdzono (${res.result.approvals}/${res.result.threshold}) w kwarantannie Shadow Mode.`
            : `Odrzucono „${res.result.title}” — przeniesiono do kwarantanny.`,
      );
    }
  };

  const handleCrystallizeGap = async (gap: CapabilityGapRecord) => {
    const res = await omniInvoke<ShadowCapabilityRecord>("gaps.crystallize", {
      gapKey: gap.gapKey,
      title: gap.summary,
      description: `Skrystalizowano z luki ${gap.detector} (${gap.domain})`,
    });
    if (res.ok && res.result) {
      setShadowCards((prev) => [res.result!, ...prev.filter((c) => c.id !== res.result!.id)]);
      setNotice(`Przeniesiono lukę „${gap.summary}” do kwarantanny Shadow Mode (0/5).`);
    }
  };

  const handleRunDailyImprover = async () => {
    if (runningDailyImprover) return;
    setRunningDailyImprover(true);
    try {
      const res = await runDailyImproverCycle({ repoPath: repoPath || undefined });
      if (res.status) setDailyImproverStatus(res.status);
      if (res.ok && res.run) {
        setNotice(`Cykl darmowych modeli zakończony (0,00 PLN): ${res.run.findings.length} propozycji.`);
      } else {
        setNotice(res.reason || res.error || "Nie udało się uruchomić cyklu darmowych modeli.");
      }
    } finally {
      setRunningDailyImprover(false);
    }
  };

  const handleToggleDailyImprover = async (enabled: boolean) => {
    const st = await updateDailyImproverConfig({ enabled, repoPath: repoPath || undefined });
    if (st && st.ok) setDailyImproverStatus(st);
    setNotice(enabled ? "Codzienny harmonogram (04:15, 0,00 PLN) włączony." : "Codzienny harmonogram wstrzymany.");
  };

  const handleQueueDailyFinding = async (finding: ForgeDailyImproverFinding) => {
    const res = await enqueueForgeDaemonJob({
      goal: `[DailyFreeImprover 0,00 PLN] ${finding.title} (${finding.targetFile}): ${finding.solution}`,
      engine: "forge_free_mesh",
      repoPath: repoPath || undefined,
    });
    if (res && res.ok && res.job) {
      setDaemonJobs((prev) => [res.job!, ...prev]);
      setNotice(`Zlecono do izolowanego Worktree: ${res.job.id}`);
    } else {
      setNotice(res?.error || "Nie udało się dodać zadania do kolejki Worktree.");
    }
  };

  useEffect(() => {
    if (!connected) return;
    let alive = true;
    const pullBeaconAndChanges = () => {
      void fetchForgeBeaconStatus()
        .then((b) => { if (alive && b) setBeacon(b); })
        .catch(() => undefined);
      void fetchForgeChanges()
        .then((c) => { if (alive && c) setChangesSnapshot(c); })
        .catch(() => undefined);
    };
    pullBeaconAndChanges();
    void listForgeMemoryEntries({ repoPath: repoPath || undefined })
      .then((res) => { if (alive && res && Array.isArray(res.entries)) setMemoryEntries(res.entries); })
      .catch(() => undefined);
    const id = window.setInterval(pullBeaconAndChanges, 3500);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [connected, repoPath]);

  const handleApplyChangeCard = async (taskId: string) => {
    try {
      const res = await applyForgeChangeCard(taskId);
      if (res.changes) setChangesSnapshot(res.changes);
      setNotice(res.ok ? "Zmiana została wgrana do repozytorium." : (res.error || "Nie udało się wgrać zmiany."));
      void fetchForgeBeaconStatus().then((b) => { if (b) setBeacon(b); }).catch(() => undefined);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Nie udało się wgrać zmiany.");
    }
  };

  const handleDiscardChangeCard = async (taskId: string) => {
    try {
      const res = await discardForgeChangeCard(taskId);
      if (res.changes) setChangesSnapshot(res.changes);
      setNotice(res.ok ? "Zmiana została odrzucona i usunięta z Poczekalni." : (res.error || "Nie udało się odrzucić zmiany."));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Nie udało się odrzucić zmiany.");
    }
  };

  const handleRevertChangeCard = async (taskId: string, sha: string | null) => {
    try {
      const res = await revertForgeChangeCard(taskId, sha);
      if (res.changes) setChangesSnapshot(res.changes);
      setNotice(res.ok ? "Cofnięto tę zmianę bezpiecznie." : (res.error || "Nie udało się cofnąć zmiany."));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Nie udało się cofnąć zmiany.");
    }
  };

  const handlePingAllFree = async () => {
    try {
      const res = await pingAllForgeProvidersFree();
      if (res && Array.isArray(res.results)) {
        setPingResults(res.results);
        setNotice(`Sprawdzono ${res.results.length} darmowych połączeń (0,00 zł).`);
      }
      void quotaHud.refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Test połączeń nie powiódł się.");
    }
  };

  const handleResetSafetyBreaker = async () => {
    try {
      const res = await resetForgeSafetyBreaker();
      if (res.ok) {
        setNotice("Bezpiecznik zresetowany — możesz wznowić pracę kolejki.");
        void fetchForgeBeaconStatus().then((b) => { if (b) setBeacon(b); }).catch(() => undefined);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Nie udało się zresetować bezpiecznika.");
    }
  };

  const handleDeleteMemoryEntry = async (id: string) => {
    try {
      const res = await deleteForgeMemoryEntry(id, repoPath || undefined);
      if (res.ok) {
        setMemoryEntries((prev) => prev.filter((item) => item.id !== id));
        setNotice("Wpis usunięty z lokalnej pamięci projektu.");
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Nie udało się usunąć wpisu pamięci.");
    }
  };

  const handleAddGoalToQueueTop = async () => {
    const trimmed = goal.trim();
    if (!trimmed) return;
    setNonstopBusy(true);
    try {
      const res = await enqueueNonstopCustomTask({
        title: trimmed.slice(0, 72),
        prompt: trimmed,
        priorityFront: true,
        repoPath: repoPath || undefined,
      });
      if (res && res.ok) {
        setNotice("Dodano zadanie na szczyt kolejki nocnej.");
        void fetchForgeBeaconStatus().then((b) => { if (b) setBeacon(b); }).catch(() => undefined);
      } else {
        setNotice(res?.error || "Nie udało się dodać zadania do kolejki.");
      }
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleToggleNonstopQueue = async (enabled: boolean) => {
    if (nonstopBusy) return;
    setNonstopBusy(true);
    try {
      const st = await updateNonstopQueueConfig({ enabled, repoPath: repoPath || undefined });
      if (st && st.ok) setNonstopStatus(st);
      setNotice(
        enabled
          ? "🟢 Autonomiczna praca 24/7 nad JARVIS-em (0,00 PLN) WŁĄCZONA — kolejka wznawia po resecie limitów free."
          : "⏸ Autonomiczna praca 24/7 WYŁĄCZONA — wszystkie darmowe limity są zarezerwowane wyłącznie dla Ciebie.",
      );
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleToggleNonstopAutoApply = async (autoApplyVerified: boolean) => {
    if (nonstopBusy) return;
    setNonstopBusy(true);
    try {
      const st = await updateNonstopQueueConfig({ autoApplyVerified, repoPath: repoPath || undefined });
      if (st && st.ok) setNonstopStatus(st);
      setNotice(
        autoApplyVerified
          ? "✅ Auto-wdrażanie zweryfikowanych zmian (ES2019 + Testy PASS) włączone."
          : "🛡 Zmiany po testach będą czekać jako READY_TO_APPLY do ręcznego zatwierdzenia.",
      );
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleToggleNonstopAutoCommit = async (autoCommitVerified: boolean) => {
    if (nonstopBusy) return;
    setNonstopBusy(true);
    try {
      const st = await updateNonstopQueueConfig({ autoCommitVerified, repoPath: repoPath || undefined });
      if (st && st.ok) setNonstopStatus(st);
      setNotice(
        autoCommitVerified
          ? "💾 Atomowy auto-commit Git po każdym zadaniu PASS włączony (chroni przed kolizjami worktree, bez git push)."
          : "⏸ Auto-commit Git wyłączony — wdrożone pliki pozostaną jako lokalne zmiany robocze.",
      );
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleRunSelfHeal = async () => {
    if (selfHealBusy) return;
    setSelfHealBusy(true);
    try {
      const res = await triggerNonstopSelfHeal();
      if (res.status && res.status.ok) setNonstopStatus(res.status);
      const count = (res.healedActions?.length || 0) + (res.resetStaleRunning || 0);
      setNotice(
        count > 0
          ? `🛠 Auto-Naprawa zakończona: usunięto ${count} przeszkód (${(res.healedActions || []).join("; ") || "reset zadań"}).`
          : "🛠 Watchdog: repozytorium, blokady Git i worktree są w pełni zdrowe.",
      );
    } finally {
      setSelfHealBusy(false);
    }
  };

  const handleRefreshCommits = () => {
    void fetchRecentForgeCommits(8).then((r) => {
      if (r && r.ok) setRecentCommits(r.commits || []);
    }).catch(() => {});
  };

  const handleRefreshProjects = () => {
    setProjectsBusy(true);
    void fetchForgeProjects()
      .then((snap) => {
        if (snap && snap.ok) setProjectsSnapshot(snap);
      })
      .finally(() => setProjectsBusy(false));
  };

  const handleVerifyProjects = (projectId: string | null) => {
    setVerifyingProjectId(projectId || "__all__");
    setProjectsBusy(true);
    void verifyForgeProjectsNow({ projectId, runVitestProbe: true })
      .then((res) => {
        if (res.ok && res.snapshot) {
          setProjectsSnapshot(res.snapshot);
          setNotice(`🛡 Agent Kontrolujący zakończył odbiór projektów (${res.verifiedCount || 0}).`);
        } else if (!res.ok) {
          setNotice(`⚠ ${res.error || "Nie udało się potwierdzić stanu projektu."}`);
        }
      })
      .finally(() => {
        setVerifyingProjectId("");
        setProjectsBusy(false);
      });
  };

  const handleCreateProject = async (payload: {
    title: string;
    descriptionPl: string;
    checklistItems?: string[];
    autoEnqueue: boolean;
  }): Promise<boolean> => {
    setProjectsBusy(true);
    try {
      const res = await createForgeProject(payload);
      if (res.ok && res.snapshot) {
        setProjectsSnapshot(res.snapshot);
        void fetchNonstopQueueStatus(repoPath || undefined).then((st) => {
          if (st && st.ok) setNonstopStatus(st);
        }).catch(() => {});
        setNotice(`➕ Dodano projekt „${payload.title}” — checklista aktywna.`);
        return true;
      }
      setNotice(`⚠ ${res.error || "Nie udało się zapisać projektu."}`);
      return false;
    } finally {
      setProjectsBusy(false);
    }
  };

  const handleSaveProjectNotebook = async (payload: ForgeSaveNotebookPayload): Promise<boolean> => {
    setProjectsBusy(true);
    try {
      const res = await saveForgeProjectNotebook(payload);
      if (res.ok && res.snapshot) {
        setProjectsSnapshot(res.snapshot);
        setNotice("📓 Zapisano notatnik — Nadzorca i agenci uwzględnią te informacje (bez budowania 2×).");
        return true;
      }
      setNotice(`⚠ ${res.error || "Nie udało się zapisać notatnika projektu."}`);
      return false;
    } finally {
      setProjectsBusy(false);
    }
  };

  const handleSaveTaskNotebook = async (payload: ForgeSaveTaskNotebookPayload): Promise<boolean> => {
    const res = await saveForgeTaskNotebook(payload);
    if (res.ok && res.status) {
      setNonstopStatus(res.status);
      setNotice("📓 Zapisano notatnik zadania kolejki 24/7.");
      return true;
    }
    setNotice(`⚠ ${res.error || "Nie udało się zapisać notatnika zadania."}`);
    return false;
  };

  const handleAddProjectItem = async (payload: {
    projectId: string;
    titlePl: string;
    kind: ForgeProjectChecklistKind;
    autoEnqueue: boolean;
  }): Promise<boolean> => {
    setProjectsBusy(true);
    try {
      const res = await addForgeProjectChecklistItem(payload);
      if (res.ok && res.snapshot) {
        setProjectsSnapshot(res.snapshot);
        void fetchNonstopQueueStatus(repoPath || undefined).then((st) => {
          if (st && st.ok) setNonstopStatus(st);
        }).catch(() => {});
        return true;
      }
      return false;
    } finally {
      setProjectsBusy(false);
    }
  };

  const handleEnqueueProjectPrompt = (promptText: string, titlePl: string, verifyTestFile?: string) => {
    void enqueueNonstopCustomTask({
      title: titlePl.slice(0, 110),
      prompt: promptText,
      verifyTestFile: verifyTestFile || "",
      priorityFront: true,
      repoPath: repoPath || undefined,
    }).then((res) => {
      if (res.ok && res.status) {
        setNonstopStatus(res.status);
        setNotice(`📋 Dodano punkt projektu do kolejki 24/7: „${titlePl}”.`);
      }
    }).catch(() => {});
  };

  const handleRefreshWeakPoints = () => {
    setWeakPointsBusy(true);
    void fetchForgeWeakPoints()
      .then((wp) => { if (wp && wp.ok) setWeakPointsSnapshot(wp); })
      .finally(() => setWeakPointsBusy(false));
  };

  const handleAnalyzeWeakPoints = () => {
    setWeakPointsBusy(true);
    void analyzeForgeWeakPointsNow()
      .then((res) => {
        if (res.ok && res.snapshot) {
          setWeakPointsSnapshot(res.snapshot);
          setNotice(`🔍 Przeskanowano słabe punkty i połączono fakty (+${res.factDiscoveriesAdded || 0} odkryć).`);
        } else if (!res.ok) {
          setNotice(`⚠ ${res.error || "Nie udało się uruchomić skanu słabych punktów."}`);
        }
      })
      .finally(() => setWeakPointsBusy(false));
  };

  const handleToggleWeakPointsAuto = (enabled: boolean) => {
    setWeakPointsBusy(true);
    void updateForgeWeakPointsConfig({ autoEnqueueVerified: enabled })
      .then((wp) => {
        if (wp && wp.ok) {
          setWeakPointsSnapshot(wp);
          setNotice(enabled ? "🟢 Auto-dodawanie zweryfikowanych pomysłów: WŁĄCZONE." : "⏸ Auto-dodawanie zweryfikowanych pomysłów: WYŁĄCZONE.");
        }
      })
      .finally(() => setWeakPointsBusy(false));
  };

  const handleProposeWeakPointIdea = async (payload: {
    titlePl: string;
    rationalePl: string;
    targetFiles: string[];
    verifyTestFile: string;
  }): Promise<boolean> => {
    setWeakPointsBusy(true);
    try {
      const res = await proposeForgeEvolutionIdea(payload);
      if (res.ok && res.snapshot) {
        setWeakPointsSnapshot(res.snapshot);
        setNotice(
          res.verification?.verifiedGood
            ? `🚀 Pomysł przeszedł 5/5 bramek (${res.verification.score}/100) — etap ${res.verification.rolloutStage}.`
            : `⚠ Bramka zatrzymała pomysł: ${res.verification?.reasonPl || "wymaga zawężenia"}`,
        );
        return true;
      }
      return false;
    } finally {
      setWeakPointsBusy(false);
    }
  };

  const handleRevertCommit = async (sha: string) => {
    if (!sha || revertingSha) return;
    setRevertingSha(sha);
    try {
      const res = await revertForgeCommit(sha);
      if (res.ok) {
        setNotice(`⏪ Bezpiecznie cofnięto commit ${sha} (nowy HEAD: ${res.newHeadSha || "—"}).`);
        handleRefreshCommits();
      } else {
        setNotice(res.error || "Nie udało się cofnąć commita.");
      }
    } finally {
      setRevertingSha("");
    }
  };

  const handleRunSupervisorReview = async () => {
    if (supervisorBusy) return;
    setSupervisorBusy(true);
    try {
      const res = await triggerForgeSupervisorReview();
      if (res.status && res.status.ok) setNonstopStatus(res.status);
      if (res.ok && res.report) {
        setNotice(
          `🧠 Nadzorca (${res.report.reviewerModel || "critic"}): spójność ${res.report.coherenceScore ?? "—"}/100, nowe fakty: ${res.report.factsAdded || 0}, dodane zadania: ${res.report.queuedTasks?.length || 0}.`,
        );
      } else {
        setNotice(res.reason || res.error || "Nie udało się uruchomić audytu Nadzorcy.");
      }
    } finally {
      setSupervisorBusy(false);
    }
  };

  const handleSaveApiKey = async (payload: { providerId: string; apiKey: string; appendPool?: boolean }) => {
    if (savingApiKey) return;
    setSavingApiKey(true);
    try {
      const res = await saveForgeProviderKey({ ...payload, repoPath: repoPath || undefined });
      if (res.ok) {
        if (Array.isArray(res.providers)) setProviders(res.providers);
        if (Array.isArray(res.accounts)) setAccounts(res.accounts);
        if (Array.isArray(res.harnesses)) setHarnesses(res.harnesses);
        setNotice(`✅ Zapisano klucz ${res.envName || payload.providerId} (${res.maskedHint || "••••"}) w sejfie .env (0600) — pula ×${res.keyPoolSize || 1} gotowa.`);
      } else {
        setNotice(res.error || "Nie udało się zapisać klucza API.");
      }
    } finally {
      setSavingApiKey(false);
    }
  };

  const handleTriggerNonstopTick = async () => {
    if (nonstopBusy) return;
    setNonstopBusy(true);
    try {
      const res = await triggerNonstopQueueTick(repoPath || undefined);
      if (res.status && res.status.ok) setNonstopStatus(res.status);
      setNotice(res.started ? "▶ Uruchomiono kolejny krok kolejki 24/7 w izolowanym Git worktree." : (res.reason || res.error || "Brak wolnego zadania."));
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleAddNonstopCustomTask = async () => {
    const t = nonstopTitle.trim();
    const p = nonstopPrompt.trim();
    if (!t || !p || nonstopBusy) return;
    setNonstopBusy(true);
    try {
      const res = await enqueueNonstopCustomTask({ title: t, prompt: p, priorityFront: true, repoPath: repoPath || undefined });
      if (res.ok) {
        if (res.status) setNonstopStatus(res.status);
        setNonstopTitle("");
        setNonstopPrompt("");
        setNonstopFormOpen(false);
        setNotice(`➕ Dodano zadanie na początek kolejki 24/7: „${t}”.`);
      } else {
        setNotice(res.error || "Nie udało się dodać zadania do kolejki 24/7.");
      }
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleResetSkippedNonstop = async () => {
    if (nonstopBusy) return;
    setNonstopBusy(true);
    try {
      const res = await resetSkippedNonstopTasks(repoPath || undefined);
      if (res.status && res.status.ok) setNonstopStatus(res.status);
      setNotice(
        res.ok
          ? `🔄 Przywrócono ${res.resetCount || 0} pominiętych zadań do kolejki 24/7.`
          : (res.error || "Nie udało się przywrócić pominiętych zadań."),
      );
    } finally {
      setNonstopBusy(false);
    }
  };

  const handleUpdateOllama = async (patch: {
    endpoint?: string;
    addModel?: string;
    removeModel?: string;
    activeModel?: string;
    roleModels?: Partial<{ architect: string; developer: string; debugger: string; reviewer: string }>;
  }) => {
    if (ollamaBusy) return;
    setOllamaBusy(true);
    try {
      const st = await updateForgeOllamaConfig(patch);
      setOllamaState(st);
      setNotice(st.ok ? `🦙 Zapisano konfigurację Ollama (${st.endpoint}).` : (st.error || "Błąd konfiguracji Ollama."));
    } finally {
      setOllamaBusy(false);
    }
  };

  const handlePullOllama = async (model: string) => {
    if (ollamaBusy) return;
    setOllamaBusy(true);
    try {
      const res = await pullForgeOllamaModel(model);
      if (res.state) setOllamaState(res.state);
      setNotice(res.ok ? `⬇ Rozpoczęto pobieranie modelu Ollama: ${model}` : (res.error || "Nie udało się uruchomić ollama pull."));
    } finally {
      setOllamaBusy(false);
    }
  };

  const handleScanOpportunities = async () => {
    if (scanningOpps) return;
    setScanningOpps(true);
    try {
      const res = await omniInvoke<{ opportunities?: OpportunityCardRecord[]; rejectedByCritic?: unknown[] }>(
        "opportunity.scan",
        { maxOpportunities: 12 },
      );
      if (res.ok && res.result) {
        setOpportunities(Array.isArray(res.result.opportunities) ? res.result.opportunities : []);
        setRejectedByCriticCount(Array.isArray(res.result.rejectedByCritic) ? res.result.rejectedByCritic.length : 0);
        setNotice(`Skan Opportunity Engine zakończony (${res.rttMs} ms).`);
      }
    } finally {
      setScanningOpps(false);
    }
  };

  const handleApplyLivePatch = () => {
    if (!diffOverride?.worktreePath || !diffOverride.files || applyingPatch) return;
    setConfirmRequest({
      id: "hot-swap-confirm",
      title: "Zastosować łatkę Hot-Swap?",
      message: `Operacja zastosuje ${diffOverride.files.length} plik(ów) z worktree (${diffOverride.patchMode || "HOT_SWAP_READY"}).`,
      confirmLabel: "Zastosuj Hot-Swap",
      onConfirm: async () => {
        setApplyingPatch(true);
        try {
          const res = await omniInvoke<{ applied?: boolean; patchClass?: string; appliedFiles?: string[] }>(
            "forge.applyLivePatch",
            {
              worktreePath: diffOverride.worktreePath,
              files: diffOverride.files!.map((f) => f.path),
            },
          );
          if (res.ok && res.result?.applied) {
            setNotice(`Zastosowano łatkę z worktree (${res.result.patchClass || "HOT_SWAP_READY"}).`);
            await refreshOmniCockpit();
          } else {
            setNotice(res.error || "Nie udało się zastosować łatki z worktree.");
          }
        } finally {
          setApplyingPatch(false);
        }
      },
    });
  };

  const activeBusy = isRunActive(activeRun?.status);
  const needsUserDecision = Boolean(
    activeRun && (activeRun.status === "waiting_approval" || activeRun.pendingDecision?.required),
  );
  const attemptsList = activeRun?.attemptHistory || [];
  const verdictLabel = activeRun?.verdict || (
    activeRun?.status === "completed" ? "PASS" : activeRun?.status === "waiting_approval" ? "DECISION" : ""
  );
  const selectedFile = activeRun?.modifiedFiles.find((f) => f.path === selectedFilePath)
    || activeRun?.modifiedFiles[0]
    || null;

  const displayedDiffText = useMemo(() => {
    if (diffOverride?.content) return diffOverride.content;
    if (selectedFile?.diff) return selectedFile.diff;
    return activeTraceBundle?.execution?.find((e) => Boolean(e.gitDiff))?.gitDiff || "";
  }, [diffOverride, selectedFile, activeTraceBundle]);

  const filteredExecutionEntries = useMemo(() => {
    const entries = activeTraceBundle?.execution || [];
    const stageDef = LADDER_STAGES.find((s) => s.id === selectedLadderId);
    return entries.filter((entry) => {
      if (errorsOnlyFilter && entry.exitCode === 0 && !entry.stderr) return false;
      if (stageDef && stageDef.filterStep && selectedLadderId !== "zakres") {
        const stepLower = String(entry.step || "").toLowerCase();
        if (selectedLadderId === "werdykt" || stepLower.indexOf(stageDef.filterStep) !== -1 || entries.length === 1) {
          return true;
        }
        return false;
      }
      return true;
    });
  }, [activeTraceBundle, selectedLadderId, errorsOnlyFilter]);

  const hasExecutionFailure = Boolean(activeTraceBundle?.execution?.some((e) => e.exitCode !== 0));
  const watchdogClassification = diffOverride?.patchMode
    || (selectedFile?.path && /^(electron|portable|launcher)\//.test(selectedFile.path)
      ? "READY_TO_APPLY"
      : "HOT_SWAP_READY");

  const gitInfo = repoInspect?.profile?.git;
  const workspaceName = repoInspect?.profile?.name || extractRepoBasename(repoPath || "");

  // Dynamiczna lista poleceń dla Command Palette (Ctrl+Shift+P)
  const paletteCommands = useMemo<ForgePaletteCommand[]>(() => {
    const cmds: ForgePaletteCommand[] = [
      { id: "nav-overview", group: "Widok", label: "Przegląd Workbench", keywords: "overview home pulpit", run: () => setActiveSection("overview") },
      { id: "nav-projects", group: "Widok", label: "Projekty i Autonomiczna Checklista", keywords: "projects projekty checklista nadzorca zyczenia", run: () => setActiveSection("projects") },
      { id: "nav-missions", group: "Widok", label: "Zadania i Słabe Punkty (Mission Control)", keywords: "missions historia timeline compare", run: () => { setMissionsSubTab("list"); setActiveSection("missions"); } },
      { id: "nav-weakpoints", group: "Widok", label: "Słabe punkty, łączenie faktów i pomysły AI", keywords: "weak points bledy slabe punkty fakty pomysly", run: () => { setMissionsSubTab("weakpoints"); setActiveSection("missions"); } },
      { id: "nav-fleet", group: "Widok", label: "Flota agentów", keywords: "fleet agenty cli", run: () => setActiveSection("fleet") },
      { id: "nav-review", group: "Widok", label: "Zmiany i Diff (Code Review Studio)", keywords: "review diff patch worktree", run: () => setActiveSection("review") },
      { id: "nav-evidence", group: "Widok", label: "Dowody i Testy (Evidence Center)", keywords: "evidence testy trace replay", run: () => setActiveSection("evidence") },
      { id: "nav-evolution", group: "Widok", label: "Ewolucja (Backlog, Shadow, Opportunity)", keywords: "evolution shadow backlog fix", run: () => setActiveSection("evolution") },
      { id: "nav-providers", group: "Widok", label: "Modele, Dostawcy i Zasoby", keywords: "providers models guardrails oauth", run: () => setActiveSection("providers") },
      { id: "preset-focus", group: "Układ", label: "Tryb FOCUS (maksymalna przestrzeń centralna)", keywords: "focus preset uklad", run: () => applyPreset("focus") },
      { id: "preset-eng", group: "Układ", label: "Tryb ENGINEERING (pliki, diff, inspektor)", keywords: "engineering preset uklad", run: () => applyPreset("engineering") },
      { id: "preset-mon", group: "Układ", label: "Tryb MONITORING (misje, agenci, logi)", keywords: "monitoring preset uklad", run: () => applyPreset("monitoring") },
      { id: "scale-100", group: "Skala", label: "Skala interfejsu: 100%", keywords: "zoom skala 100", run: () => setUiScale("100") },
      { id: "scale-110", group: "Skala", label: "Skala interfejsu: 110%", keywords: "zoom skala 110", run: () => setUiScale("110") },
      { id: "scale-125", group: "Skala", label: "Skala interfejsu: 125%", keywords: "zoom skala 125", run: () => setUiScale("125") },
      { id: "act-refresh", group: "Akcja", label: "Odśwież stan serwera Forge", keywords: "refresh odswiez", run: () => void refreshState() },
      { id: "act-theme", group: "Akcja", label: matrixTheme ? "Przełącz motyw na Obsidian" : "Przełącz motyw na Matrix", keywords: "theme motyw matrix obsidian", run: () => setMatrixTheme(!matrixTheme) },
    ];
    if (!standalone) {
      cmds.push({ id: "act-window", group: "Okno", label: "Otwórz Forge w osobnym oknie Desktop", keywords: "window okno standalone", run: () => void handleOpenStandaloneWindow() });
    }
    for (const m of modelCatalog.slice(0, 11)) {
      cmds.push({
        id: `model-${m.id}`,
        group: "Model",
        label: `Wybierz model: ${m.shortLabel}`,
        detail: `${m.costBadge} · ${m.speedLabelPl}`,
        keywords: `${m.title} ${m.engine}`,
        run: () => handlePickCatalogModel(m),
      });
    }
    for (const r of runs.slice(0, 5)) {
      cmds.push({
        id: `run-${r.id}`,
        group: "Misja",
        label: r.goal.slice(0, 72),
        detail: `${r.id} · ${normalizeMissionStatus(r.status).code}`,
        run: () => { setActiveRun(r); setActiveSection("missions"); setInspectorMode("mission"); },
      });
    }
    if (activeRun) {
      for (const f of activeRun.modifiedFiles.slice(0, 6)) {
        cmds.push({
          id: `file-${f.path}`,
          group: "Plik",
          label: f.path,
          detail: f.action,
          run: () => { setSelectedFilePath(f.path); setDiffOverride(null); setActiveSection("review"); setInspectorMode("file"); },
        });
      }
    }
    return cmds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelCatalog, runs, activeRun, matrixTheme, standalone, applyPreset, setActiveSection, setUiScale, setMatrixTheme, refreshState]);

  const toolbar = (
    <div className="smw-toolbar" data-testid="forge-command-header">
      <div className="smw-repo-pill" title={repoPath || "Domyślne repozytorium"}>
        <GitBranch size={13} aria-hidden="true" />
        <strong>{workspaceName}</strong>
        {gitInfo?.branch && (
          <code>{gitInfo.branch}{gitInfo.head ? `@${gitInfo.head}` : ""}{gitInfo.dirty ? "*" : ""}</code>
        )}
      </div>

      <div className="smw-seg-group" role="group" aria-label="Presety układu Workbench" data-testid="forge-preset-switcher">
        {(["focus", "engineering", "monitoring"] as ForgeWorkspacePreset[]).map((p) => (
          <button
            key={p}
            type="button"
            className={`smw-seg-btn${workspacePreset === p ? " is-active" : ""}`}
            aria-pressed={workspacePreset === p}
            onClick={() => applyPreset(p)}
            data-testid={`forge-preset-${p}`}
          >
            {p.toUpperCase()}
          </button>
        ))}
      </div>

      <div className="smw-seg-group" role="group" aria-label="Powiększenie interfejsu" data-testid="forge-scale-switcher">
        {(["100", "110", "125"] as ForgeUiScale[]).map((sc) => (
          <button
            key={sc}
            type="button"
            className={`smw-seg-btn${uiScale === sc ? " is-active" : ""}`}
            aria-pressed={uiScale === sc}
            onClick={() => setUiScale(sc)}
            data-testid={`forge-scale-${sc}`}
          >
            {sc}%
          </button>
        ))}
      </div>

      <button
        type="button"
        className="ows-tool-btn"
        onClick={() => {
          const next: ForgeCostPolicy = costPolicy === "zero_cost" ? "local_only" : "zero_cost";
          setCostPolicy(next);
          void refreshState(repoPath, next);
        }}
        title="Twardy limit kosztowy 0,00 PLN — przełącz między darmową pulą API a wyłącznie lokalną Ollamą"
      >
        {costPolicy === "zero_cost" ? "🛡 0,00 PLN" : "💻 Ollama"}
      </button>

      <button
        type="button"
        className="ows-tool-btn"
        onClick={() => setPaletteOpen(true)}
        data-testid="forge-open-palette-btn"
        title="Paleta komend i wyszukiwanie (Ctrl+Shift+P)"
      >
        <Command size={14} aria-hidden="true" />
        <span>Szukaj</span>
      </button>

      <div className="smw-notify-wrap">
        <button
          type="button"
          className="ows-tool-btn"
          onClick={() => setNotifyOpen((v) => !v)}
          aria-expanded={notifyOpen}
          aria-label={`Powiadomienia (${notifications.length})`}
          data-testid="forge-notify-btn"
        >
          <Bell size={14} aria-hidden="true" />
          <span>{notifications.length}</span>
        </button>
        {notifyOpen && (
          <div className="smw-notify-popover" role="region" aria-label="Centrum powiadomień Forge" data-testid="forge-notify-popover">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>Powiadomienia ({notifications.length})</strong>
              <button type="button" className="fmf-btn" style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }} onClick={() => setNotifyOpen(false)}>
                Zamknij
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Brak aktywnych alertów ani oczekujących decyzji.</p>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className={`smw-notify-item is-${n.severity}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <strong>{n.title}</strong>
                    {n.at && <span className="muted ots-tabular">{n.at}</span>}
                  </div>
                  <span className="muted">{n.detail}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <button type="button" className="ows-tool-btn" onClick={() => void refreshState()} title="Odśwież stan Forge">
        <RefreshCw size={14} aria-hidden="true" />
        <span>Odśwież</span>
      </button>
    </div>
  );

  const leftPane = (
    <ForgeNavSidebar
      activeSection={activeSection}
      projectsCount={projectsSnapshot?.projects.length || nonstopStatus?.projectsSummary?.totalProjects || 5}
      missionsCount={runs.length + daemonJobs.length}
      agentsCount={harnesses.filter((h) => h.status === "ready").length || ENGINE_CARDS.length}
      changedFilesCount={(activeRun?.modifiedFiles.length || 0) + daemonReadyCount}
      evidenceCount={traces.length + (activeRun?.testResults.length || 0)}
      evolutionCount={backlogItems.length + shadowCards.length + opportunities.length}
      providersCount={providers.length}
      runs={runs}
      activeRun={activeRun}
      onSelectSection={(sec) => setActiveSection(sec)}
      onSelectRun={(r) => {
        setActiveRun(r);
        setSelectedFilePath(r.modifiedFiles[0]?.path || "");
        setDiffOverride(null);
        setInspectorMode("mission");
        setActiveSection("missions");
      }}
      onSelectFile={(fp) => {
        setSelectedFilePath(fp);
        setDiffOverride(null);
        setInspectorMode("file");
        setActiveSection("review");
      }}
    />
  );

  const rightPane = (
    <ForgeContextualInspector
      mode={inspectorMode}
      onChangeMode={setInspectorMode}
      activeRun={activeRun}
      selectedFilePath={selectedFile?.path || diffOverride?.label || ""}
      displayedDiffText={displayedDiffText}
      watchdogClassification={watchdogClassification}
      activeTraceBundle={activeTraceBundle}
      liveRoute={liveRoute}
      harnesses={harnesses}
      providers={providers}
      hardware={hardware}
      guardrails={guardrails}
      memory={memory}
      genomeRules={genomeRules}
    />
  );

  const bottomDrawer = (
    <ForgeOperationsDock
      activeTab={dockTab}
      onChangeTab={setDockTab}
      maximized={dockMaximized}
      onToggleMaximize={() => setDockMaximized((v) => !v)}
      activeRun={activeRun}
      harnessResult={harnessResult}
      daemonJobs={daemonJobs}
      activeTraceBundle={activeTraceBundle}
      connected={connected}
      guardrails={guardrails}
      accountsConnected={accountsConnectedCount}
      accountsTotal={accounts.length || 10}
      harnessesReady={harnessesReadyCount}
      harnessesTotal={harnesses.length || 9}
    />
  );

  const renderCodeReviewBlock = () => (
    <ForgeCodeReviewStudio
      activeRun={activeRun}
      daemonJobs={daemonJobs}
      selectedFilePath={selectedFile?.path || ""}
      onSelectFile={(fp) => { setSelectedFilePath(fp); setDiffOverride(null); setInspectorMode("file"); }}
      diffOverride={diffOverride}
      displayedDiffText={displayedDiffText}
      watchdogClassification={watchdogClassification}
      applyingPatch={applyingPatch}
      activeBusy={activeBusy}
      onSelectDaemonDiff={(job) => {
        setDiffOverride({
          label: `Worktree ${job.id} — ${job.goal.slice(0, 40)}`,
          content: job.diff,
          patchMode: "READY_TO_APPLY",
          daemonJobId: job.id,
        });
        setInspectorMode("file");
      }}
      onApplyHotSwap={handleApplyLivePatch}
      onRequestApplyDaemonJob={requestApplyDaemonJob}
      onRequestRollback={() => requestRollback()}
    />
  );

  const renderEvidenceBlock = () => (
    <ForgeEvidenceCenter
      traces={traces}
      selectedTraceId={selectedTraceId}
      onSelectTraceId={(id) => { setSelectedTraceId(id); setInspectorMode("trace"); }}
      activeTraceBundle={activeTraceBundle}
      selectedLadderId={selectedLadderId}
      onSelectLadderId={setSelectedLadderId}
      errorsOnlyFilter={errorsOnlyFilter}
      onToggleErrorsOnly={() => setErrorsOnlyFilter((v) => !v)}
      filteredExecutionEntries={filteredExecutionEntries}
      hasExecutionFailure={hasExecutionFailure}
    />
  );

  const renderEvolutionBlock = () => (
    <ForgeEvolutionCenter
      evolutionTab={evolutionTab}
      onChangeTab={setEvolutionTab}
      fixInput={fixInput}
      onChangeFixInput={setFixInput}
      onSubmitFix={() => void handleCaptureFixSubmit()}
      backlogItems={backlogItems}
      shadowCards={shadowCards}
      gapsList={gapsList}
      genomeRules={genomeRules}
      opportunities={opportunities}
      rejectedByCriticCount={rejectedByCriticCount}
      scanningOpps={scanningOpps}
      daemonJobs={daemonJobs}
      onShadowFeedback={(id, ok) => void handleShadowFeedback(id, ok)}
      onCrystallizeGap={(g) => void handleCrystallizeGap(g)}
      onScanOpportunities={() => void handleScanOpportunities()}
      onPreviewOpportunity={(opp) => {
        setDiffOverride({
          label: `${opp.sourceFile} — ${opp.title}`,
          content: formatOpportunityPreviewDiff(opp),
          worktreePath: opp.worktreeProof?.worktreePath,
          patchMode: "HOT_SWAP_READY",
        });
        setInspectorMode("file");
      }}
      dailyImproverStatus={dailyImproverStatus}
      runningDailyImprover={runningDailyImprover}
      onRunDailyImprover={() => void handleRunDailyImprover()}
      onToggleDailyImprover={(en) => void handleToggleDailyImprover(en)}
      onQueueDailyFinding={(finding) => void handleQueueDailyFinding(finding)}
      nonstopQueueStatus={nonstopStatus}
      onToggleNonstopQueue={(en) => void handleToggleNonstopQueue(en)}
      onToggleNonstopAutoApply={(aa) => void handleToggleNonstopAutoApply(aa)}
      onTriggerNonstopTick={() => void handleTriggerNonstopTick()}
    />
  );

  const workspaceBody = (
    <WorkspaceLayout
      moduleId="forge"
      title="Jarvis Forge IDE"
      subtitle={
        activeRun
          ? `${PHASE_LABEL[activeRun.status] || activeRun.status} · ${activeRun.progressPct}%`
          : (matrixTheme ? "Sovereign Matrix Workbench · polityka zero_cost" : "Obsidian Workbench · polityka zero_cost")
      }
      breadcrumbs={["JARVIS", "Forge Workbench", activeSection.toUpperCase()]}
      saveStatus={goal.trim() || fixInput.trim() ? "dirty" : "saved"}
      leftLabel="Nawigacja"
      rightLabel="Inspektor"
      bottomLabel="Panel operacyjny"
      defaultPanes={{ left: 245, right: 310, bottom: 205 }}
      toolbar={toolbar}
      left={leftPane}
      right={rightPane}
      bottom={bottomDrawer}
      onClose={onClose}
    >
      <div className={`ots-forge-cockpit${viewPrefs.themeMode === "light" ? " is-light-theme" : ""}`} data-verbosity={viewPrefs.verbosity}>
        <ForgeStatusStrip beacon={beacon} />
        <ForgeTopFuelBar
          hud={quotaHud.hud}
          nowMs={quotaHud.nowMs}
          busyMode={quotaHud.busyMode}
          drawerOpen={quotaHud.drawerOpen}
          verbosity={viewPrefs.verbosity}
          themeMode={viewPrefs.themeMode}
          calmBanner={quotaHud.calmBanner}
          onChangeMode={(m) => {
            void quotaHud.changeMode(m);
            if (m === "LOCAL_ONLY") setCostPolicy("local_only");
            else if (m === "FREE_LOCK") setCostPolicy("zero_cost");
            else if (m === "HYBRID") setCostPolicy("allow_paid");
          }}
          onToggleDrawer={toggleQuotaDrawer}
          onChangeVerbosity={(v) => viewPrefs.setVerbosity(v)}
          onToggleTheme={() => viewPrefs.setThemeMode(viewPrefs.themeMode === "dark" ? "light" : "dark")}
        />
        <ForgeQuotaDrawer
          open={quotaHud.drawerOpen}
          hud={quotaHud.hud}
          goal={goal}
          preflight={quotaHud.preflight}
          verbosity={viewPrefs.verbosity}
          onClose={() => quotaHud.setDrawerOpen(false)}
          onRefresh={() => void quotaHud.refresh()}
          onToggleProvider={(pid, patch) => void quotaHud.toggleProvider(pid, patch)}
          onRunPreflight={(g) => void quotaHud.runPreflight(g)}
        />
        {viewPrefs.verbosity === "basic" ? (
          <ForgeSimpleCockpit
            beacon={beacon}
            hud={quotaHud.hud}
            changes={changesSnapshot}
            goal={goal}
            onChangeGoal={setGoal}
            autoEnabled={nonstopStatus?.config?.enabled ?? false}
            autoApplyVerified={nonstopStatus?.config?.autoApplyVerified ?? false}
            preflight={quotaHud.preflight}
            memoryEntries={memoryEntries}
            pingResults={pingResults}
            busy={nonstopBusy || launching}
            onToggleAuto={(en) => void handleToggleNonstopQueue(en)}
            onToggleApplyMode={(askBeforeApply) => void handleToggleNonstopAutoApply(!askBeforeApply)}
            onResetBreaker={() => void handleResetSafetyBreaker()}
            onRunNow={() => void handleLaunch()}
            onAddQueueTop={() => void handleAddGoalToQueueTop()}
            onApplyChange={(taskId) => void handleApplyChangeCard(taskId)}
            onDiscardChange={(taskId) => void handleDiscardChangeCard(taskId)}
            onRevertChange={(taskId, sha) => void handleRevertChangeCard(taskId, sha)}
            onToggleProvider={(pid, patch) => void quotaHud.toggleProvider(pid, patch)}
            onPingAllFree={() => void handlePingAllFree()}
            onDeleteMemory={(id) => void handleDeleteMemoryEntry(id)}
            onRunPreflight={(g) => void quotaHud.runPreflight(g)}
          />
        ) : (
        <>
        <ForgeMasterControl
          activeRun={activeRun}
          providers={providers}
          branch={activeRun && !activeRun.worktreePath && activeRun.repoRoot === repoPath ? gitInfo?.branch || null : null}
          onResume={() => void handleResume()}
          onPause={() => void handlePause()}
          onStop={() => void handleCancel()}
          onShowDiff={() => { setActiveSection("review"); setInspectorMode("file"); }}
          onShowLogs={() => setDockTab("logs")}
          onShowAgents={() => setActiveSection("fleet")}
          onShowTests={() => { setActiveSection("evidence"); setDockTab("tests"); }}
          onRollback={() => requestRollback()}
        />
        {activeSection === "projects" && (
          <ForgeProjectsView
            connected={connected}
            snapshot={projectsSnapshot}
            busy={projectsBusy}
            verifyingId={verifyingProjectId}
            onRefresh={handleRefreshProjects}
            onVerifyProject={handleVerifyProjects}
            onCreateProject={handleCreateProject}
            onAddChecklistItem={handleAddProjectItem}
            onEnqueueSinglePrompt={handleEnqueueProjectPrompt}
            onSaveNotebook={handleSaveProjectNotebook}
          />
        )}

        {activeSection === "missions" && (
          <ForgeMissionsView
            runs={runs}
            activeRun={activeRun}
            onSelectRun={(r) => { setActiveRun(r); setSelectedFilePath(r.modifiedFiles[0]?.path || ""); setDiffOverride(null); setInspectorMode("mission"); }}
            onRequestRollback={(r) => requestRollback(r)}
            daemonJobs={daemonJobs}
            onViewDaemonDiff={(job) => {
              setDiffOverride({ label: `Worktree ${job.id}`, content: job.diff, patchMode: "READY_TO_APPLY", daemonJobId: job.id });
              setActiveSection("review");
              setInspectorMode("file");
            }}
            onRequestApplyJob={requestApplyDaemonJob}
            onDiscardJob={(id) => void handleDaemonDiscard(id)}
            missionsSubTab={missionsSubTab}
            onChangeMissionsSubTab={setMissionsSubTab}
            connected={connected}
            weakPointsSnapshot={weakPointsSnapshot}
            weakPointsBusy={weakPointsBusy}
            onRefreshWeakPoints={handleRefreshWeakPoints}
            onAnalyzeWeakPoints={handleAnalyzeWeakPoints}
            onToggleWeakPointsAuto={handleToggleWeakPointsAuto}
            onProposeWeakPointIdea={handleProposeWeakPointIdea}
            nonstopQueueStatus={nonstopStatus}
            onSaveTaskNotebook={handleSaveTaskNotebook}
          />
        )}

        {activeSection === "fleet" && (
          <ForgeFleetView
            harnesses={harnesses}
            activeRun={activeRun}
            daemonJobs={daemonJobs}
            harnessRunning={harnessRunning}
            harnessResult={harnessResult}
            selectedEngine={selectedEngine}
          />
        )}

        {activeSection === "review" && renderCodeReviewBlock()}
        {activeSection === "evidence" && renderEvidenceBlock()}
        {activeSection === "evolution" && renderEvolutionBlock()}

        {activeSection === "providers" && (
          <ForgeProvidersView
            hardware={hardware}
            providers={providers}
            accounts={accounts}
            modelCatalog={modelCatalog}
            guardrails={guardrails}
            customGuardText={customGuardText}
            onChangeCustomGuardText={setCustomGuardText}
            savingGuards={savingGuards}
            onSaveGuardrails={(p) => void handleSaveGuardrails(p)}
            loggingInId={loggingInId}
            onLoginHarness={(id) => void handleLoginHarness(id)}
            onPickModel={handlePickCatalogModel}
            memory={memory}
            ollamaState={ollamaState}
            ollamaBusy={ollamaBusy}
            onUpdateOllama={(p) => void handleUpdateOllama(p)}
            onPullOllama={(m) => void handlePullOllama(m)}
            savingApiKey={savingApiKey}
            onSaveApiKey={(p) => void handleSaveApiKey(p)}
          />
        )}

        {activeSection === "overview" && (
          <>
            <MatrixRainHeader
              matrixTheme={matrixTheme}
              rainPaused={rainPaused}
              harnessesReady={harnessesReadyCount}
              harnessesTotal={harnesses.length || 9}
              accountsConnected={accountsConnectedCount}
              accountsTotal={accounts.length || 10}
              freeProvidersReady={readyCount}
              checkingAccounts={checkingAccounts}
              standalone={standalone}
              gitBranch={gitInfo?.branch || null}
              gitHead={gitInfo?.head || null}
              onToggleMatrixTheme={() => setMatrixTheme(!matrixTheme)}
              onToggleRainPaused={() => setRainPaused(!rainPaused)}
              onVerifyAccounts={() => void handleVerifyAccounts()}
              onOpenStandaloneWindow={() => void handleOpenStandaloneWindow()}
            />

            <div className="fmf-status-strip" data-testid="forge-live-status-strip">
              <div className="fmf-status-tile">
                <span className="fmf-status-label">Serwer & Prywatność</span>
                <span className="fmf-status-value">
                  {connected ? "🟢 :3220 Online" : "🔴 :3220 Offline"} · {PRIVACY_POLICY_PL[guardrails?.repoPrivacyPolicy || "eea_safe_free"]}
                </span>
              </div>
              <div className="fmf-status-tile">
                <span className="fmf-status-label">Limity Darmowych API</span>
                <span className="fmf-status-value ots-tabular">
                  NIM ×{nvProvider?.keyPoolSize || 0}
                  {nvProvider?.rateLimit?.remainingRequests ? ` · req:${nvProvider.rateLimit.remainingRequests}` : ""}
                  {cfProvider?.cloudflareNeurons ? ` · CF ${cfProvider.cloudflareNeurons.used}/${cfProvider.cloudflareNeurons.limit}` : " · 0,00 PLN"}
                </span>
              </div>
              <div className="fmf-status-tile">
                <span className="fmf-status-label">Demon Pracy w Tle (Worktree)</span>
                <span className="fmf-status-value ots-tabular">
                  {daemonRunningCount} pracuje · {daemonReadyCount} gotowe
                </span>
              </div>
              <div className="fmf-status-tile">
                <span className="fmf-status-label">Stałe Prompty Ochronne</span>
                <span className="fmf-status-value ots-tabular">
                  🛡 {activeGuardRulesCount}/{guardrails?.rules.length || 5} reguł aktywnych
                </span>
              </div>
            </div>

            <ForgeLiveCommandDeck
              connected={connected}
              nonstopStatus={nonstopStatus}
              nonstopBusy={nonstopBusy}
              selfHealBusy={selfHealBusy}
              goal={goal}
              onChangeGoal={setGoal}
              launching={launching}
              enqueuingBg={enqueuingBg}
              activeRun={activeRun}
              recentCommits={recentCommits}
              selectedCommitSha={selectedCommitSha}
              onSelectCommitSha={setSelectedCommitSha}
              revertingSha={revertingSha}
              onToggleAutonomous={(en) => void handleToggleNonstopQueue(en)}
              onTriggerStep={() => void handleTriggerNonstopTick()}
              onRunSelfHeal={() => void handleRunSelfHeal()}
              onLaunchNow={() => void handleLaunch()}
              onEnqueueBg={() => void handleEnqueueBackground()}
              onRevertCommit={(sha) => void handleRevertCommit(sha)}
              onRefreshCommits={handleRefreshCommits}
              onOpenProjects={() => setActiveSection("projects")}
              onOpenWeakPoints={() => { setMissionsSubTab("weakpoints"); setActiveSection("missions"); }}
            />

            {viewPrefs.verbosity === "diagnostic" && quotaHud.hud && (
              <section className="fmf-section-card" aria-label="Diagnostyka sandboxa i magazynu" data-testid="omega-diagnostic-panel">
                <div className="fmf-section-kicker">TRYB DIAGNOSTYCZNY · SANDBOX & QUOTA SQLITE</div>
                <div style={{ fontSize: 12, lineHeight: 1.5 }}>
                  <div>Sandbox <code>run_command</code>: <strong>{quotaHud.hud.sandboxStatus.mode}</strong> ({quotaHud.hud.sandboxStatus.reason || "ok"})</div>
                  <div>Magazyn limitów: <strong>{quotaHud.hud.storageKind}</strong> · Gotowych dostawców: <strong>{quotaHud.hud.readyCount}</strong></div>
                </div>
              </section>
            )}
            <div className="fmf-focus-bar">
              <div style={{ display: "flex", flex: "1 1 260px", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  aria-label="Katalog repozytorium"
                  value={repoPath}
                  onChange={(e) => setRepoPath(e.target.value)}
                  placeholder="Ścieżka repozytorium…"
                  style={{ width: "100%", maxWidth: 520, minWidth: 220, minHeight: 36, fontSize: 13, padding: "0 10px", borderRadius: 6, border: "1px solid var(--smw-border-strong)", background: "var(--smw-bg-primary)", color: "var(--smw-text-primary)" }}
                />
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="fmf-btn" onClick={() => setShowModelGuide((v) => !v)} data-testid="forge-toggle-model-guide-btn">
                  {showModelGuide ? "Ukryj przewodnik modeli" : `📚 Modele: który do czego (${modelCatalog.length})`}
                </button>
                <button type="button" className="fmf-btn" onClick={() => setShowGuardrails((v) => !v)} data-testid="forge-toggle-guardrails-btn">
                  {showGuardrails ? "Ukryj prompty ochronne" : `🛡 Prompty ochronne (${activeGuardRulesCount})`}
                </button>
                <button type="button" className="fmf-btn" onClick={() => setActiveSection("providers")} data-testid="forge-open-ollama-btn">
                  🦙 Własne Ollama ({(ollamaState?.installedModels.length || 0) + (ollamaState?.customModels.length || 0)})
                </button>
                <button type="button" className="fmf-btn" onClick={() => setActiveSection("providers")} data-testid="forge-open-apikey-vault-btn">
                  🔑 Dodaj darmowy klucz API
                </button>
                <button type="button" className="fmf-btn" onClick={() => setShowAccounts((v) => !v)} data-testid="forge-toggle-accounts-btn">
                  {showAccounts ? "Ukryj konta" : `Pokaż konta (${accountsConnectedCount}/${accounts.length || 10})`}
                </button>
              </div>
            </div>

            {showGuardrails && (
              <section className="fmf-section-card" aria-label="Stałe Prompty Ochronne" data-testid="forge-guardrails-panel">
                <div className="fmf-section-head">
                  <div>
                    <div className="fmf-section-kicker">OCHRONA REPOZYTORIUM · WSTRZYKIWANE DO KAŻDEGO SILNIKA</div>
                    <div className="fmf-section-title">Stałe Prompty Ochronne i Polityka Prywatności</div>
                  </div>
                  <select
                    aria-label="Polityka prywatności repozytorium"
                    value={guardrails?.repoPrivacyPolicy || "eea_safe_free"}
                    onChange={(e) => void handleSaveGuardrails({ repoPrivacyPolicy: e.target.value as RepoPrivacyPolicy })}
                    style={{ minHeight: 34, fontSize: 13, padding: "0 10px", borderRadius: 6 }}
                  >
                    <option value="eea_safe_free">EOG Safe Free (domyślny)</option>
                    <option value="public_sandbox">Public Sandbox (pełna darmowa pula)</option>
                    <option value="private_client_repo">Private Client Repo (tylko Ollama)</option>
                  </select>
                </div>
                <div className="fmf-guardrail-list">
                  {(guardrails?.rules || []).map((rule) => (
                    <label key={rule.id} className="fmf-guardrail-item">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        disabled={savingGuards}
                        onChange={() => {
                          const next = (guardrails?.rules || [])
                            .map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                            .filter((r) => r.enabled)
                            .map((r) => r.id);
                          void handleSaveGuardrails({ enabledRuleIds: next });
                        }}
                      />
                      <span>
                        <strong style={{ display: "block", fontSize: 13 }}>{rule.label}</strong>
                        <span className="muted" style={{ fontSize: 12 }}>{rule.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </section>
            )}

            <section className="fmf-section-card" aria-label="Status kont i autoryzacji" data-testid="forge-accounts-bar">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">KONTA I POŁĄCZENIA</div>
                  <div className="fmf-section-title">
                    Matrix autoryzacji ({accountsConnectedCount}/{accounts.length || 13} kont · {harnessesReadyCount}/{harnesses.length || 7} silników CLI)
                  </div>
                </div>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 34, fontSize: 12 }}
                  onClick={() => setShowAccounts((v) => !v)}
                >
                  {showAccounts ? "Zwiń kafelki kont" : "Rozwiń kafelki kont"}
                </button>
              </div>
              {showAccounts && (
                accounts.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Kliknij <strong>„Sprawdź konta”</strong>, aby zweryfikować sesje OAuth i klucze z RAM serwera Forge (:3220).
                  </p>
                ) : (
                  <div className="fmf-accounts-grid">
                    {accounts.map((acc) => {
                      const badgeCls = acc.connected ? "is-ok" : acc.status === "billing_quarantine" ? "is-warn" : "is-cyan";
                      return (
                        <div key={acc.id} className={`fmf-account-card${acc.connected ? " is-connected" : acc.status === "billing_quarantine" ? " is-quarantine" : ""}`}>
                          <div className="fmf-account-head">
                            <span>{acc.label}</span>
                            <span className={`fmf-badge ${badgeCls}`}>{acc.costBadge}</span>
                          </div>
                          <div className="fmf-account-sub">{acc.detail}</div>
                          {acc.canLoginInteractive && acc.loginHarnessId && !acc.connected && (
                            <button
                              type="button"
                              className="fmf-btn"
                              style={{ minHeight: 44, fontSize: 12 }}
                              disabled={loggingInId === acc.loginHarnessId}
                              onClick={() => void handleLoginHarness(acc.loginHarnessId!)}
                              data-testid={`forge-login-${acc.loginHarnessId}`}
                            >
                              {loggingInId === acc.loginHarnessId ? "Otwieram terminal…" : "🔑 Zaloguj OAuth"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </section>

            <section className="fmf-section-card fmf-router-card" aria-label="Auto-Router Złożoności Modeli" data-testid="forge-auto-router-bar">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">INTELIGENTNY DOBÓR MODELU · FREE 0,00 PLN ⇄ APEX FRONTIER</div>
                  <div className="fmf-section-title">
                    {apexRouterEnabled
                      ? "👑 Sovereign Apex Omni-Router: RADA FLAGOWCÓW"
                      : (autoRouterEnabled ? "🧭 Auto-Router Złożoności: AKTYWNY (0,00 PLN)" : "🎯 Tryb ręcznego wyboru silnika")}
                  </div>
                  <p className="fmf-section-lead">
                    {apexRouterEnabled
                      ? "4-mózgowa kaskada: Architekt Strategiczny → Chirurg Kodu (Worktree) → Kontr-Recenzent innej rodziny → Weryfikacja lub Turniej 2 Worktree."
                      : "Ocenia trudność opisu (0–100) i dobiera najlepszy silnik. Przełącz na Apex Omni-Router, aby uruchomić Radę Flagowców (Ultra + Codex + opcjonalnie Paid Cloud)."}
                  </p>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={`fmf-btn${apexRouterEnabled ? " fmf-btn-apex" : ""}`}
                    onClick={() => {
                      setApexRouterEnabled((v) => {
                        const next = !v;
                        if (next) setPreferZeroCostRouter(false);
                        return next;
                      });
                    }}
                    data-testid="forge-apex-paid-router-toggle"
                  >
                    {apexRouterEnabled ? "👑 Apex Paid / Ultra: WŁ." : "👑 Przełącz na Płatny / Apex Router"}
                  </button>
                  <button
                    type="button"
                    className={`fmf-btn${autoRouterEnabled ? " is-active-router" : ""}`}
                    onClick={() => setAutoRouterEnabled((v) => !v)}
                    data-testid="forge-auto-router-toggle"
                  >
                    {autoRouterEnabled ? "🧭 Auto-Router: WŁ." : "🧭 Wróć do Auto-Routera"}
                  </button>
                  <button
                    type="button"
                    className={`fmf-btn${preferZeroCostRouter ? " is-active-free" : ""}`}
                    onClick={() => {
                      setPreferZeroCostRouter((v) => {
                        const next = !v;
                        if (next) setApexRouterEnabled(false);
                        return next;
                      });
                    }}
                    data-testid="forge-zero-cost-router-toggle"
                  >
                    {preferZeroCostRouter ? "💸 Tylko 0,00 PLN: WŁ." : "💸 Tryb 0,00 PLN (WYŁ.)"}
                  </button>
                </div>
              </div>

              {apexRouterEnabled && (
                <div className="fmf-apex-panel" data-testid="forge-apex-cascade-panel">
                  <div className="fmf-apex-modes">
                    <button
                      type="button"
                      className={`fmf-btn${apexMode === "ultra_codex" ? " fmf-btn-primary" : ""}`}
                      onClick={() => setApexMode("ultra_codex")}
                    >
                      👑 Pakiet Ultra + Codex (0 PLN dopłat)
                    </button>
                    <button
                      type="button"
                      className={`fmf-btn${apexMode === "paid_cloud" ? " fmf-btn-apex" : ""}`}
                      onClick={() => setApexMode("paid_cloud")}
                    >
                      💎 Pełny Paid Cloud + Ultra (limit sesji)
                    </button>
                    <button
                      type="button"
                      className={`fmf-btn${apexMode === "competitive_dual" ? " fmf-btn-primary" : ""}`}
                      onClick={() => setApexMode("competitive_dual")}
                    >
                      ⚔ Turniej 2 Worktree (wybiera najlepszy PASS)
                    </button>
                    {apexMode === "paid_cloud" && (
                      <label className="fmf-apex-cap ots-tabular">
                        Bezpiecznik sesji:
                        <select
                          aria-label="Maksymalny budżet sesji płatnego routera USD"
                          value={apexBudgetUsd}
                          onChange={(e) => setApexBudgetUsd(Number(e.target.value) || 2)}
                        >
                          <option value={1}>$1.00</option>
                          <option value={2}>$2.00</option>
                          <option value={5}>$5.00</option>
                          <option value={10}>$10.00</option>
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="fmf-apex-stages">
                    {(apexPreview?.stages || [
                      { step: 1, rolePl: "Architekt Strategiczny", model: "Claude Opus 5.5 / Gemini Orchestrator", whyPl: "Plan wieloplikowy i ochrona kontraktów." },
                      { step: 2, rolePl: "Chirurg Kodu", model: "Claude Sonnet 5.5 / Gemini 4 Hydrogen", whyPl: "Precyzyjna edycja w izolowanym Git Worktree." },
                      { step: 3, rolePl: "Kontr-Recenzent", model: "OpenAI Codex Review / Cohere Command-A", whyPl: "Niezależna recenzja innej rodziny modeli." },
                      { step: 4, rolePl: "Weryfikator / Turniej", model: apexMode === "competitive_dual" ? "2 × równoległe Worktree" : "ES2019 + ESLint + Vitest + Commit", whyPl: "Wygrywa wyłącznie 100% zielonych testów." },
                    ]).map((st) => (
                      <div key={st.step} className="fmf-apex-stage">
                        <div className="fmf-status-label">ETAP {st.step} · {st.rolePl}</div>
                        <strong style={{ fontSize: 12.5 }}>{st.model}</strong>
                        <span className="muted" style={{ fontSize: 11.5 }}>{st.whyPl}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="fmf-route-box" data-testid="forge-route-recommendation">
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="fmf-badge is-cyan">
                    Trudność: {liveRoute.difficulty.labelPl} ({liveRoute.difficulty.score}/100)
                  </span>
                  <span className="fmf-badge is-warn">Typ: {liveRoute.intent.labelPl}</span>
                  <span className={`fmf-badge ${liveRoute.recommended.zeroCostStrict ? "is-ok" : "is-cyan"}`}>
                    {liveRoute.recommended.costBadge}
                  </span>
                  <span className="fmf-badge is-ok">{liveRoute.recommended.speedLabelPl}</span>
                </div>
                <div style={{ fontSize: 14, color: "var(--smw-text-primary)", fontWeight: 700 }}>
                  Dobrany model: <span>{liveRoute.recommended.title}</span>
                </div>
                <div className="fmf-account-sub">
                  <strong>Dlaczego:</strong> {liveRoute.recommended.reasonPl}
                </div>
              </div>
            </section>

            {showModelGuide && (
              <section className="fmf-section-card" aria-label="Przewodnik wyboru modeli Forge" data-testid="forge-model-guide-panel">
                <div className="fmf-section-head">
                  <div>
                    <div className="fmf-section-kicker">PORADNIK INŻYNIERSKI · KTÓRY MODEL DO CZEGO</div>
                    <div className="fmf-section-title">Katalog {modelCatalog.length} profili modeli</div>
                  </div>
                  <div className="fmf-focus-tabs">
                    {[
                      { id: "all", label: "Wszystkie" },
                      { id: "free", label: "0,00 PLN Free" },
                      { id: "ultra", label: "Ultra & Sub" },
                      { id: "fast", label: "⚡ Szybkie" },
                      { id: "deep", label: "🧠 Architektura" },
                      { id: "review", label: "🔍 Review" },
                    ].map((fTab) => (
                      <button
                        key={fTab.id}
                        type="button"
                        className={`fmf-focus-tab${modelGuideFilter === fTab.id ? " is-active" : ""}`}
                        onClick={() => setModelGuideFilter(fTab.id as typeof modelGuideFilter)}
                      >
                        {fTab.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="fmf-model-guide-grid">
                  {filteredModelCatalog.map((item) => {
                    const isCurrent = !autoRouterEnabled
                      && selectedEngine === item.engine
                      && (!item.agyModel || agyModel === item.agyModel);
                    return (
                      <article
                        key={item.id}
                        className={`fmf-model-card${item.zeroCostStrict ? " is-free" : " is-ultra"}${isCurrent ? " is-selected" : ""}`}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13.5 }}>{item.shortLabel}</strong>
                          <span className={`fmf-badge ${item.zeroCostStrict ? "is-ok" : "is-warn"}`}>{item.costBadge}</span>
                        </div>
                        <div className="fmf-account-sub">{item.speedLabelPl} · {item.providerLabel}</div>
                        <div className="fmf-model-desc"><span className="fmf-model-tag-ok">Do czego najlepszy:</span> {item.bestForPl}</div>
                        <div className="fmf-model-desc"><span className="fmf-model-tag-warn">Kiedy unikać:</span> {item.avoidWhenPl}</div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 4 }}>
                          <span className="fmf-proto-tag">{item.engine}</span>
                          <button
                            type="button"
                            className="fmf-btn"
                            style={{ minHeight: 44, padding: "4px 10px", fontSize: 12 }}
                            onClick={() => handlePickCatalogModel(item)}
                            data-testid={`forge-pick-model-${item.id}`}
                          >
                            {isCurrent ? "✓ Wybrany" : "Wybierz ten model"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            <section className="fmf-section-card" aria-label="Silniki kodowania" data-testid="forge-engines-grid">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">KROK 1 · WYBIERZ SILNIK KODOWANIA</div>
                  <div className="fmf-section-title">9 zintegrowanych trybów (darmowe, Ultra i CLI)</div>
                  <p className="fmf-section-lead">
                    Kliknij kartę, aby przełączyć się na ręczny wybór silnika. Do codziennej darmowej pracy najlepiej sprawdza się Free Autopilot, a do trudnej architektury — Antigravity lub Claude Opus 5.5 (Ultra).
                  </p>
                </div>
                <span className="fmf-badge is-cyan">
                  AKTYWNY: {ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name || selectedEngine}
                </span>
              </div>
              <div className="fmf-engines-grid">
                {ENGINE_CARDS.map((card) => {
                  const liveInfo = harnesses.find((h) => h.id === card.id);
                  const badgeText = card.id === "forge_free_mesh"
                    ? (readyCount > 0 ? `GOTOWY · ${readyCount}` : "AUTO 0 PLN")
                    : card.id === "arena"
                      ? "DO 3 SILNIKÓW"
                      : liveInfo ? liveInfo.statusLabel : card.cost;
                  const badgeCls = card.id === "forge_free_mesh" || card.id === "arena" || liveInfo?.status === "ready"
                    ? "fmf-badge is-ok"
                    : liveInfo?.status === "needs_login" ? "fmf-badge is-warn" : "fmf-badge is-cyan";
                  return (
                    <button
                      key={card.id}
                      type="button"
                      className={`fmf-engine-card${card.ultra ? " is-ultra" : ""}${selectedEngine === card.id ? " is-selected" : ""}`}
                      onClick={() => {
                        setAutoRouterEnabled(false);
                        setSelectedEngine(card.id);
                        setEngineMode(card.defaultMode);
                        if (card.id === "claude_ultra") setAgyModel("claude-opus-5-5-high");
                        if (card.id === "antigravity" && agyModel.indexOf("claude-") === 0) setAgyModel("gemini-4-neon-high");
                        setInspectorMode("agent");
                      }}
                      data-testid={`forge-engine-${card.id}`}
                    >
                      <div className="fmf-engine-top">
                        <span className="fmf-engine-name">{card.icon} {card.name}</span>
                        <span className="fmf-proto-tag">{card.proto}</span>
                      </div>
                      <span className="fmf-engine-desc">{card.desc}</span>
                      <div className="fmf-engine-meta">
                        <span>{liveInfo?.version || card.cost}</span>
                        <span className={badgeCls}>{badgeText}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
              <div className="ots-zone-head">
                <label htmlFor="forge-goal-input" className="ots-zone-kicker">
                  KROK 2 · OPISZ ZADANIE ({autoRouterEnabled ? `Auto: ${liveRoute.recommended.shortLabel}` : (ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name || selectedEngine)})
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  {(selectedEngine === "antigravity" || selectedEngine === "claude_ultra") && (
                    <select
                      aria-label="Wybierz model Google AI Ultra"
                      value={agyModel}
                      onChange={(e) => setAgyModel(e.target.value)}
                      style={{ minHeight: 34, fontSize: 13, padding: "0 8px", borderRadius: 6 }}
                    >
                      <option value="gemini-4-neon-high">Gemini 4 Neon (High)</option>
                      <option value="gemini-4-hydrogen-high">Gemini 4 Hydrogen (High)</option>
                      <option value="gemini-pro-orchestrator-neon">Orchestrator (Neon)</option>
                      <option value="claude-opus-5-5-high">Claude Opus 5.5 (High)</option>
                      <option value="claude-sonnet-5-5-high">Claude Sonnet 5.5 (High)</option>
                    </select>
                  )}
                  {selectedEngine !== "forge_free_mesh" && selectedEngine !== "arena" && (
                    <select
                      aria-label="Tryb wykonania silnika CLI"
                      value={engineMode}
                      onChange={(e) => setEngineMode(e.target.value as ForgeHarnessMode)}
                      style={{ minHeight: 34, fontSize: 13, padding: "0 8px", borderRadius: 6 }}
                    >
                      <option value="read_only">Tylko odczyt / Analiza</option>
                      <option value="plan">Plan architektury</option>
                      <option value="write">Edycja kodu (worktree)</option>
                      {selectedEngine === "codex" && <option value="review">Codex Code Review</option>}
                    </select>
                  )}
                  <span className="ots-pill is-emerald ots-tabular">0,00 PLN DEFAULT</span>
                  <button
                    type="button"
                    className={`fmf-btn${fullAutonomy ? " is-active-autonomy" : ""}`}
                    style={{ minHeight: 34, padding: "0 10px", fontSize: 12 }}
                    onClick={() => setFullAutonomy(!fullAutonomy)}
                    data-testid="forge-full-autonomy-toggle"
                    title="Pełna autonomia narzędzi jak Antigravity (nadal chroni limit 0,00 PLN i sekrety)"
                  >
                    {fullAutonomy ? "⚡ Pełna Autonomia: WŁ." : "🛡 Pełna Autonomia: WYŁ."}
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <textarea
                  id="forge-goal-input"
                  className="ta forge-goal-ta"
                  style={{ flex: "1 1 340px", minHeight: 64, fontSize: 14, background: "var(--smw-bg-root)", color: "var(--smw-text-primary)", border: "1px solid var(--smw-border-strong)", borderRadius: 8, padding: 10 }}
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="Co mam zbudować, naprawić, przejrzeć lub porównać w repozytorium?"
                  disabled={launching || harnessRunning}
                />
                <button
                  type="button"
                  className="fmf-btn fmf-btn-primary"
                  style={{ minHeight: 46, padding: "10px 18px", fontSize: 14 }}
                  disabled={!connected || launching || harnessRunning || (!goal.trim() && !(selectedEngine === "codex" && engineMode === "review"))}
                  onClick={() => void handleLaunch()}
                >
                  <Play size={15} aria-hidden="true" />{" "}
                  <span>
                    {launching || harnessRunning
                      ? "Pracuję…"
                      : autoRouterEnabled
                        ? `Uruchom (Auto: ${liveRoute.recommended.shortLabel})`
                        : selectedEngine === "forge_free_mesh"
                          ? "Uruchom Autopilot"
                          : selectedEngine === "arena"
                            ? "Uruchom Arenę"
                            : `Uruchom ${ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name.split(" ")[0] || "Silnik"}`}
                  </span>
                </button>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 46, padding: "10px 14px", fontSize: 13.5 }}
                  disabled={!connected || enqueuingBg || !goal.trim()}
                  onClick={() => void handleEnqueueBackground()}
                  data-testid="forge-enqueue-bg-btn"
                >
                  {enqueuingBg ? "Dodaję…" : "🔄 Wyślij w tle (Worktree)"}
                </button>
              </div>
              <div className="fmf-presets-row">
                {FREE_CREATION_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="fmf-preset-chip"
                    onClick={() => {
                      setAutoRouterEnabled(false);
                      setSelectedEngine(preset.engine);
                      setEngineMode(preset.mode);
                      setGoal(preset.prompt);
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {!activeRun && (
                <div className="chips" style={{ flexWrap: "wrap" }}>
                  {EXAMPLES.map((ex) => (
                    <button key={ex} type="button" className="chip" onClick={() => setGoal(ex)}>
                      {ex}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <section className="fmf-section-card" aria-label="Autonomiczna kolejka 24/7" data-testid="forge-nonstop-panel">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">
                    AUTONOMICZNA PRACA 24/7 · 0,00 PLN · EPOKA #{nonstopStatus?.epoch ?? 1}
                  </div>
                  <div className="fmf-section-title">
                    Wielodniowa kolejka ulepszania JARVIS-a ({nonstopStatus?.counts?.completed ?? 0}/{nonstopStatus?.counts?.total ?? 240})
                  </div>
                  <p className="fmf-section-lead">
                    Cykl pracy: izolowane Git Worktree → weryfikacja ES2019, ESLint i Vitest → atomowy commit Git (bez <code>git push</code>). Gdy darmowe limity się skończą, zapisuje checkpoint i sam wznawia po resecie 429.
                  </p>
                </div>
                <span className={`fmf-badge ${!(nonstopStatus?.config?.enabled ?? false) ? "is-warn" : nonstopStatus?.queueState === "WAITING_FOR_FREE_QUOTA" ? "is-warn" : nonstopStatus?.queueState === "RUNNING" ? "is-ok" : "is-cyan"}`}>
                  {!nonstopStatus
                    ? "ŁADOWANIE STANU…"
                    : !nonstopStatus.config?.enabled
                      ? "WYŁĄCZONO — LIMITY DLA CIEBIE"
                      : nonstopStatus.queueState === "WAITING_FOR_FREE_QUOTA"
                        ? `CZEKA NA LIMIT (${nonstopStatus.nextQuotaResumeAt ? new Date(nonstopStatus.nextQuotaResumeAt).toLocaleTimeString("pl-PL") : "auto"})`
                        : nonstopStatus.queueState === "RUNNING"
                          ? "PRACUJE W WORKTREE"
                          : nonstopStatus.queueState === "YIELDING_TO_USER"
                            ? "USTĘPUJE TWOJEJ MISJI"
                            : "GOTOWA (AUTO-WZNAWIANIE)"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className={`fmf-btn${nonstopStatus?.config?.enabled ? " fmf-btn-primary" : ""}`}
                  style={{ minHeight: 44, fontSize: 12.5 }}
                  disabled={nonstopBusy}
                  onClick={() => void handleToggleNonstopQueue(!(nonstopStatus?.config?.enabled ?? false))}
                  data-testid="forge-nonstop-autonomy-toggle"
                >
                  {nonstopStatus?.config?.enabled
                    ? "🟢 Autonomiczna praca 24/7: WŁ. (Wyłącz, by zachować limity free)"
                    : "⏸ Autonomiczna praca 24/7: WYŁ. (Kliknij, by wznowić)"}
                </button>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 44, fontSize: 12.5 }}
                  disabled={nonstopBusy}
                  onClick={() => void handleToggleNonstopAutoApply(!(nonstopStatus?.config?.autoApplyVerified ?? true))}
                  data-testid="forge-nonstop-autoapply-toggle"
                >
                  {nonstopStatus?.config?.autoApplyVerified !== false
                    ? "✅ Auto-wdrażaj zweryfikowane: WŁ."
                    : "🛡 Auto-wdrażaj zweryfikowane: WYŁ."}
                </button>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 44, fontSize: 12.5 }}
                  disabled={nonstopBusy}
                  onClick={() => void handleToggleNonstopAutoCommit(!(nonstopStatus?.config?.autoCommitVerified ?? true))}
                  data-testid="forge-nonstop-autocommit-toggle"
                >
                  {nonstopStatus?.config?.autoCommitVerified !== false
                    ? "💾 Auto-commit Git: WŁ."
                    : "⏸ Auto-commit Git: WYŁ."}
                </button>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 44, fontSize: 12.5 }}
                  disabled={nonstopBusy || nonstopStatus?.queueState === "RUNNING"}
                  onClick={() => void handleTriggerNonstopTick()}
                  data-testid="forge-nonstop-tick-btn"
                >
                  ▶ Uruchom 1 krok teraz
                </button>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 44, fontSize: 12.5 }}
                  onClick={() => setNonstopFormOpen((v) => !v)}
                  data-testid="forge-nonstop-add-toggle"
                >
                  {nonstopFormOpen ? "Zamknij formularz" : "➕ Dodaj własny prompt"}
                </button>
                {(nonstopStatus?.counts?.skippedSafe || 0) > 0 && (
                  <button
                    type="button"
                    className="fmf-btn"
                    style={{ minHeight: 44, fontSize: 12.5 }}
                    disabled={nonstopBusy}
                    onClick={() => void handleResetSkippedNonstop()}
                    data-testid="forge-nonstop-reset-skipped-btn"
                  >
                    🔄 Przywróć pominięte ({nonstopStatus?.counts?.skippedSafe || 0})
                  </button>
                )}
              </div>
              <div className="fmf-nonstop-progress" role="progressbar" aria-valuenow={nonstopStatus?.counts?.completed ?? 0} aria-valuemin={0} aria-valuemax={nonstopStatus?.counts?.total ?? 120} aria-label="Postęp kolejki 24/7">
                <div
                  className="fmf-nonstop-progress-fill"
                  style={{
                    width: `${Math.min(100, Math.round(((nonstopStatus?.counts?.completed ?? 0) / Math.max(1, nonstopStatus?.counts?.total ?? 120)) * 100))}%`,
                  }}
                />
              </div>
              <div className="fmf-nonstop-stats-row ots-tabular">
                <span className="fmf-nonstop-stat">✅ Ukończone: {nonstopStatus?.counts?.completed ?? 0}</span>
                <span className="fmf-nonstop-stat">⏳ W kolejce: {nonstopStatus?.counts?.pending ?? 0}</span>
                <span className="fmf-nonstop-stat">📦 Do zastosowania: {nonstopStatus?.counts?.readyToApply ?? 0}</span>
                <span className="fmf-nonstop-stat">🛡 Pominięte: {nonstopStatus?.counts?.skippedSafe ?? 0}</span>
                {nonstopStatus?.lastCommitSha && (
                  <span className="fmf-nonstop-stat">💾 Ostatni commit: <code>{nonstopStatus.lastCommitSha}</code></span>
                )}
              </div>
              {(nonstopStatus?.recentTasks || []).length > 0 && (
                <div style={{ display: "grid", gap: 3, marginTop: 2 }}>
                  <div className="fmf-account-sub" style={{ fontWeight: 600 }}>Ostatnio przetworzone:</div>
                  {(nonstopStatus?.recentTasks || []).slice(0, 4).map((t) => (
                    <div key={t.id} className="fmf-account-sub ots-tabular">
                      • <strong>{t.status}</strong> — {t.title}
                      {t.lastCommitSha ? <span className="muted"> · commit: <code>{t.lastCommitSha}</code></span> : null}
                      {t.lastModel ? <span className="muted"> · model: <code>{t.lastModel}</code></span> : null}
                    </div>
                  ))}
                </div>
              )}
              {nonstopStatus?.lastSummary && (
                <div className="fmf-account-sub ots-tabular" style={{ marginTop: 4 }}>
                  {nonstopStatus.lastSummary}
                  {" · "}W kolejce: {nonstopStatus.counts?.pending ?? 0}
                  {" · "}Aktywne darmowe API: {nonstopStatus.quotaStatus?.readyProviders?.length ? nonstopStatus.quotaStatus.readyProviders.join(", ") : "odnawianie limitu"}
                </div>
              )}
              {nonstopFormOpen && (
                <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
                  <input
                    type="text"
                    value={nonstopTitle}
                    onChange={(e) => setNonstopTitle(e.target.value)}
                    placeholder="Krótki tytuł zadania (np. Popraw test walidatora)"
                    aria-label="Tytuł własnego zadania w kolejce 24/7"
                    style={{ minHeight: 44, padding: "0 10px", borderRadius: 6, border: "1px solid var(--smw-border-strong)", background: "var(--smw-bg-root)", color: "var(--smw-text-primary)" }}
                  />
                  <textarea
                    value={nonstopPrompt}
                    onChange={(e) => setNonstopPrompt(e.target.value)}
                    placeholder="Opisz dokładny cel i plik docelowy (darmowe modele 0,00 PLN)…"
                    aria-label="Treść promptu w kolejce 24/7"
                    rows={3}
                    style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--smw-border-strong)", background: "var(--smw-bg-root)", color: "var(--smw-text-primary)", resize: "vertical" }}
                  />
                  <div>
                    <button
                      type="button"
                      className="fmf-btn fmf-btn-primary"
                      style={{ minHeight: 44, fontSize: 12.5 }}
                      disabled={nonstopBusy || !nonstopTitle.trim() || !nonstopPrompt.trim()}
                      onClick={() => void handleAddNonstopCustomTask()}
                    >
                      Dodaj na początek kolejki 24/7
                    </button>
                  </div>
                </div>
              )}
              {(nonstopStatus?.upcomingTasks || []).length > 0 && (
                <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
                  <div className="fmf-account-sub" style={{ fontWeight: 600 }}>Najbliższe w kolejce (0,00 PLN):</div>
                  {(nonstopStatus?.upcomingTasks || []).slice(0, 3).map((t) => (
                    <div key={t.id} className="fmf-account-sub ots-tabular">
                      • <strong>#{t.order}</strong> {t.title} <span className="muted">({t.categoryLabelPl})</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="fmf-section-card" aria-label="Pozostałe limity darmowych API i czas resetu" data-testid="forge-quota-reset-panel">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">TELEMETRIA LIMITÓW NA ŻYWO · 0,00 PLN</div>
                  <div className="fmf-section-title">⏱ Pozostałe limity darmowych API i czas resetu</div>
                  <p className="fmf-section-lead">
                    Pokazuje rzeczywisty stan każdej puli darmowej, pozostałe zapytania (gdy API zwraca nagłówki HTTP), licznik wywołań w sesji oraz dokładny czas resetu limitu 429.
                  </p>
                </div>
                <span className="fmf-badge is-ok ots-tabular">
                  Gotowe pule: {nonstopStatus?.quotaStatus?.readyProviders?.length ?? 0}
                </span>
              </div>
              <div className="fmf-quota-grid">
                {(nonstopStatus?.quotaTelemetry || []).map((q) => {
                  const badgeCls = q.status === "ready" ? "is-ok" : q.status === "cooldown" ? "is-warn" : q.status === "not_configured" ? "is-cyan" : "is-danger";
                  const resetTimeLabel = q.resetAtIso ? new Date(q.resetAtIso).toLocaleTimeString("pl-PL") : null;
                  const statusText = q.status === "ready"
                    ? "🟢 GOTOWY"
                    : q.status === "cooldown"
                      ? `⏳ COOLDOWN ${q.cooldownRemainingSec}s`
                      : q.status === "billing_quarantine"
                        ? "402 BRAK ŚRODKÓW"
                        : q.status === "auth_error"
                          ? "BŁĄD KLUCZA"
                          : "NIEPODŁĄCZONY";
                  return (
                    <div key={q.id} className={`fmf-quota-card${q.status === "ready" ? " is-ready" : q.status === "cooldown" ? " is-cooldown" : ""}`}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13 }}>{q.label}{q.keyPoolSize > 1 ? ` (×${q.keyPoolSize})` : ""}</strong>
                        <span className={`fmf-badge ${badgeCls} ots-tabular`}>{statusText}</span>
                      </div>
                      <div className="fmf-account-sub ots-tabular">
                        {q.cloudflareNeurons
                          ? `Pozostało: ${q.cloudflareNeurons.remaining}/${q.cloudflareNeurons.limit} Neurons`
                          : q.remainingRequests !== null
                            ? `Pozostało: ${q.remainingRequests}${q.limitRequests !== null ? `/${q.limitRequests}` : ""} zapytań`
                            : `Sesja: ${q.sessionCalls} wywołań · błędy 429: ${q.sessionRateLimits}`}
                      </div>
                      <div className="fmf-account-sub ots-tabular">
                        {resetTimeLabel && q.status === "cooldown"
                          ? `Reset limitu o ${resetTimeLabel} (${q.isDailyLimit ? "dobowy" : "chwilowy"})`
                          : q.resetWindowLabelPl}
                      </div>
                    </div>
                  );
                })}
                {(!nonstopStatus?.quotaTelemetry || nonstopStatus.quotaTelemetry.length === 0) && (
                  <div className="fmf-account-sub">Dane telemetrii limitów pojawią się po połączeniu z serwerem Forge (:3220).</div>
                )}
              </div>
            </section>

            <section className="fmf-section-card" aria-label="Model Nadzorujący i Pamięć Kognitywna" data-testid="forge-supervisor-memory-panel">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">OBSERVER / CRITIC · GRAF PAMIĘCI KOGNITYWNEJ · 0,00 PLN</div>
                  <div className="fmf-section-title">
                    🧠 Model Nadzorujący i ucząca się pamięć faktów
                  </div>
                  <p className="fmf-section-lead">
                    Co 3 ukończone zadania (lub po 2 pominięciach) Nadzorca (<code>Nemotron-3 Ultra 550B / Command-A</code>) ocenia spójność zmian, łączy fakty w graf wiedzy (<code>FORGE_COGNITIVE_MEMORY.md</code>) i sam dopisuje znalezione niedoskonałości do kolejki 24/7.
                  </p>
                </div>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 44, fontSize: 12.5 }}
                  disabled={supervisorBusy || !connected}
                  onClick={() => void handleRunSupervisorReview()}
                  data-testid="forge-run-supervisor-btn"
                >
                  {supervisorBusy ? "Analizuję zmiany…" : "🔍 Audyt Nadzorcy teraz"}
                </button>
              </div>
              <div className="fmf-nonstop-stats-row ots-tabular">
                <span className="fmf-nonstop-stat">📘 Lekcje FAIL→PASS: {nonstopStatus?.cognitiveStats?.lessonsCount ?? 0}</span>
                <span className="fmf-nonstop-stat">🕸 Połączone fakty: {nonstopStatus?.cognitiveStats?.factsCount ?? 0}</span>
                <span className="fmf-nonstop-stat">📄 Profile plików: {nonstopStatus?.cognitiveStats?.fileProfilesCount ?? 0}</span>
                <span className="fmf-nonstop-stat">🔍 Wnioski Nadzorcy: {nonstopStatus?.cognitiveStats?.insightsCount ?? 0}</span>
              </div>
              {nonstopStatus?.lastSupervisorReport && (
                <div className="fmf-route-box" style={{ marginTop: 4 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span className="fmf-badge is-ok ots-tabular">
                      Spójność: {nonstopStatus.lastSupervisorReport.coherenceScore ?? "—"}/100
                    </span>
                    <span className="fmf-badge is-cyan">
                      {nonstopStatus.lastSupervisorReport.reviewerModel || "critic"}
                    </span>
                    <span className="fmf-badge is-warn ots-tabular">
                      +{(nonstopStatus.lastSupervisorReport.factsAdded ?? 0)} faktów · +{(nonstopStatus.lastSupervisorReport.queuedTasks?.length ?? 0)} zadań
                    </span>
                  </div>
                  <div className="fmf-account-sub">{nonstopStatus.lastSupervisorReport.verdictPl}</div>
                </div>
              )}
            </section>

            <section className="fmf-section-card" aria-label="Kolejka Pracy w Tle" data-testid="forge-daemon-panel">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">DEMON TŁA · IZOLOWANE GIT WORKTREE + AUTO-FAILOVER</div>
                  <div className="fmf-section-title">Kolejka zadań w tle ({daemonJobs.length})</div>
                </div>
                <span className={`fmf-badge ${daemonReadyCount > 0 ? "is-ok" : "is-cyan"}`}>
                  {daemonRunningCount} PRACUJE · {daemonReadyCount} GOTOWE
                </span>
              </div>
              {daemonJobs.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  Brak zadań w tle. Kliknij <strong>„Wyślij w tle (Worktree)”</strong> — modele popracują w bezpiecznej kopii repozytorium.
                </p>
              ) : (
                <div className="fmf-daemon-list">
                  {daemonJobs.slice(0, 6).map((job) => {
                    const bCls = job.status === "READY_TO_APPLY" || job.status === "APPLIED"
                      ? "fmf-badge is-ok"
                      : job.status === "QUARANTINED_SAFE" || job.status === "FAILED"
                        ? "fmf-badge is-danger" : "fmf-badge is-warn";
                    return (
                      <div key={job.id} className="fmf-daemon-card">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13.5 }}>{job.goal}</strong>
                          <span className={bCls}>{DAEMON_STATUS_PL[job.status] || job.status}</span>
                        </div>
                        <div className="fmf-account-sub">
                          Silnik: <code>{job.activeEngine || job.requestedEngine}</code>
                          {job.failoverUsed ? " · ⇄ auto-failover" : ""}
                          {job.changedFiles.length > 0 ? ` · plików: ${job.changedFiles.length}` : ""}
                        </div>
                        {job.error && <div style={{ fontSize: 12.5, color: "#f5aaaa" }}>⚠ {job.error}</div>}
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {job.diff && (
                            <button
                              type="button"
                              className="fmf-btn"
                              style={{ minHeight: 44, fontSize: 12 }}
                              onClick={() => {
                                setDiffOverride({ label: `Worktree ${job.id}`, content: job.diff, patchMode: "READY_TO_APPLY", daemonJobId: job.id });
                                setInspectorMode("file");
                              }}
                            >
                              Podgląd Diff
                            </button>
                          )}
                          {job.status === "READY_TO_APPLY" && (
                            <button
                              type="button"
                              className="fmf-btn fmf-btn-primary"
                              style={{ minHeight: 44, fontSize: 12 }}
                              onClick={() => requestApplyDaemonJob(job.id)}
                            >
                              ✅ Zastosuj do repozytorium
                            </button>
                          )}
                          {(job.status === "READY_TO_APPLY" || job.status === "QUARANTINED_SAFE") && (
                            <button
                              type="button"
                              className="fmf-btn"
                              style={{ minHeight: 44, fontSize: 12 }}
                              onClick={() => void handleDaemonDiscard(job.id)}
                            >
                              🗑 Odrzuć
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {notice && <p className="notice" role="status">ℹ {notice}</p>}

            {activeRun && (
              <div className="ots-surface-card" style={{ display: "grid", gap: 10 }}>
                {needsUserDecision && activeRun.pendingDecision && (
                  <div className="forge-card forge-decision-card" role="alert" data-testid="autopilot-decision-card">
                    <div className="forge-row-between">
                      <div className="forge-kicker" style={{ color: "#e0a64b" }}>⚠ WYMAGANA DECYZJA UŻYTKOWNIKA</div>
                      <span className="fmf-badge is-warn">{activeRun.pendingDecision.kind}</span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14.5, marginTop: 4 }}>{activeRun.pendingDecision.title}</div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 4 }}>{activeRun.pendingDecision.reason}</div>
                    <div className="forge-actions-row">
                      {activeRun.status === "waiting_approval" && activeRun.pendingDecision.kind !== "budget_escalation" && (
                        <button type="button" className="fmf-btn fmf-btn-primary" disabled={deciding} onClick={() => void handleDecision("approve")}>
                          {deciding ? "⏳ Przetwarzam…" : "✅ Zatwierdź i wykonaj"}
                        </button>
                      )}
                      {activeRun.status === "waiting_approval" && (
                        <button type="button" className="fmf-btn" disabled={deciding} onClick={() => void handleDecision("reject")}>
                          🛑 Odrzuć operację
                        </button>
                      )}
                      {!activeBusy && (activeRun.status === "blocked" || activeRun.status === "paused") && (
                        <button type="button" className="fmf-btn fmf-btn-primary" onClick={() => void handleResume()}>
                          ▶ Wznów z checkpointu
                        </button>
                      )}
                      {!activeBusy && activeRun.modifiedFiles.length > 0 && (
                        <button type="button" className="fmf-btn" onClick={() => requestRollback(activeRun)}>
                          ↩ Cofnij zmiany
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="forge-row-between">
                  <div>
                    <div className="ots-zone-kicker">AKTYWNA MISJA</div>
                    <div className="forge-goal-title">{activeRun.goal}</div>
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    {activeBusy && (
                      <>
                        <button type="button" className="ows-tool-btn" onClick={() => void handlePause()}><Pause size={13} /> Pauza</button>
                        <button type="button" className="ows-tool-btn" onClick={() => void handleCancel()}><Square size={13} /> Przerwij</button>
                      </>
                    )}
                    {!activeBusy && (activeRun.status === "paused" || activeRun.status === "blocked") && (
                      <button type="button" className="ows-tool-btn is-on" onClick={() => void handleResume()}><Play size={13} /> Wznów</button>
                    )}
                    {!activeBusy && (
                      <button
                        type="button"
                        className="ows-tool-btn"
                        onClick={() => setActiveRun(null)}
                        data-testid="forge-dismiss-run-btn"
                        title="Zamknij kartę tej misji na ekranie głównym (historia pozostaje w zakładce Misje)"
                      >
                        ✕ Zamknij kartę misji
                      </button>
                    )}
                    <span className={normalizeMissionStatus(activeRun.status).badgeClass}>
                      {normalizeMissionStatus(activeRun.status).code}
                    </span>
                  </div>
                </div>
                <div className="forge-progress-wrap" aria-label="Postęp zadania">
                  <div className="forge-progress-bar" style={{ width: `${Math.max(4, activeRun.progressPct)}%` }} />
                </div>
                {activeRun.finalResult && (
                  <div className={`forge-subcard ${activeRun.status === "completed" ? "forge-ok" : "forge-warn"}`} data-testid="autopilot-verdict-card">
                    <div className="forge-row-between">
                      <span className="ots-zone-kicker">WYNIK KOŃCOWY</span>
                      {verdictLabel && <span className={normalizeMissionStatus(activeRun.status).badgeClass}>{verdictLabel}</span>}
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 4 }}>{activeRun.finalResult}</div>
                    {attemptsList.length > 0 && (
                      <div style={{ marginTop: 6 }}>
                        <button type="button" className="fmf-btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setShowAttempts((v) => !v)}>
                          {showAttempts ? "Ukryj próby" : `Historia prób (${attemptsList.length})`}
                        </button>
                        {showAttempts && (
                          <div className="forge-list" style={{ marginTop: 6 }}>
                            {attemptsList.map((att) => (
                              <div key={`${att.attempt}-${att.at}`} className="forge-list-item ots-tabular">
                                <span>{att.ok ? "✅" : "❌"} Próba #{att.attempt} · {att.strategy} · {att.provider}/{att.model}</span>
                                <span className="muted">{att.testsPassed}/{att.testsTotal}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className="ows-step-bar">
                  <button type="button" className={`ows-step-pill${centerTab === "diff" ? " is-active" : ""}`} onClick={() => setCenterTab("diff")}>
                    Edytor Diff ({activeRun.modifiedFiles.length})
                  </button>
                  <button type="button" className={`ows-step-pill${centerTab === "plan" ? " is-active" : ""}`} onClick={() => setCenterTab("plan")}>
                    Etapy planu ({activeRun.plan.length})
                  </button>
                  <button type="button" className={`ows-step-pill${centerTab === "memory" ? " is-active" : ""}`} onClick={() => setCenterTab("memory")}>
                    Pamięć i Lekcje ({memory?.lessons.length || 0})
                  </button>
                </div>
                {centerTab === "plan" && activeRun.plan.length > 0 && (
                  <div className="forge-list">
                    {activeRun.plan.map((s) => (
                      <div key={s.id} className="forge-list-item">
                        <span>{STEP_ICON[s.status] || "○"} <b>{s.id}.</b> {s.title}</span>
                        <span className="muted">{s.role}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="fmf-quick-jump-bar" aria-label="Szybkie przejścia do sekcji Forge">
              <span className="fmf-section-kicker" style={{ marginRight: 6 }}>SZYBKIE PRZEJŚCIA:</span>
              <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => setActiveSection("review")}>
                🔍 Code Review & Diff ({(activeRun?.modifiedFiles.length || 0) + daemonReadyCount})
              </button>
              <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => setActiveSection("evidence")}>
                📋 Dowody & Ślady ({traces.length + (activeRun?.testResults.length || 0)})
              </button>
              <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => setActiveSection("evolution")}>
                🧬 Ewolucja ({backlogItems.length + shadowCards.length + opportunities.length})
              </button>
              <button type="button" className="fmf-btn" style={{ minHeight: 36 }} onClick={() => setActiveSection("providers")}>
                🦙 Własne Modele Ollama
              </button>
            </div>
          </>
        )}
        </>
        )}
      </div>

      <ForgeCommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <ForgeConfirmDialog
        request={confirmRequest}
        busy={confirmBusy}
        onCancel={() => { if (!confirmBusy) setConfirmRequest(null); }}
        onConfirm={() => void executeConfirmedAction()}
      />
    </WorkspaceLayout>
  );

  const scaleClass = uiScale === "110" ? " is-scale-110" : uiScale === "125" ? " is-scale-125" : "";

  if (standalone) {
    return (
      <div
        className={`forge-panel is-standalone-ide${matrixTheme ? " is-matrix-foundry" : ""}${scaleClass}`}
        aria-label="JARVIS Forge — Sovereign Matrix Workbench"
      >
        {workspaceBody}
      </div>
    );
  }

  return (
    <Modal
      ariaLabel="Jarvis Autopilot — autonomiczny wykonawca zadań programistycznych"
      className={`panel-xl ows-hosted forge-panel${matrixTheme ? " is-matrix-foundry" : ""}${scaleClass}`}
      dirty={Boolean(goal.trim() || fixInput.trim())}
      onClose={onClose}
    >
      {workspaceBody}
    </Modal>
  );
}
