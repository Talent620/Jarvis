// === JARVIS AUTOPILOT & FORGE — 3-Strefowy Cockpit Obsidian Tactical Studio ===
// Zachowuje pełną kompatybilność z forgeClient, WorkspaceLayout (moduleId="forge") oraz
// łączy się na żywo z IPC Omni (Flight Recorder JSONL, Backlog /fix, Shadow Mode 5/5, Opportunity Engine).
// 100% ES2019 safe.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  FileCode2,
  Filter,
  FolderGit2,
  History,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import ZeroCostTelemetryRibbon from "./workspace/ZeroCostTelemetryRibbon";
import DiffSyntaxView, { computeDiffStats } from "./forge/DiffSyntaxView";
import MatrixRainHeader from "./forge/MatrixRainHeader";
import { openForgeWindowOnPc } from "../lib/desktop";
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
  FALLBACK_FORGE_MODEL_CATALOG,
  getForgeGuardrails,
  getForgeHarnessesStatus,
  getForgeMemory,
  getForgeModelCatalog,
  getForgeProviders,
  getForgeRun,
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
  startAutopilotRun,
  subscribeForgeRun,
  type ForgeAccountInfo,
  type ForgeCliHarnessInfo,
  type ForgeCostPolicy,
  type ForgeDaemonJob,
  type ForgeGuardrailConfig,
  type ForgeHardwareProfile,
  type ForgeHarnessId,
  type ForgeHarnessMode,
  type ForgeHarnessRunResponse,
  type ForgeMemorySnapshot,
  type ForgeModelCatalogItem,
  type ForgeModelRouteResponse,
  type ForgeProviderStatus,
  type ForgeRunState,
  type RepoPrivacyPolicy,
} from "../lib/forgeClient";

const PHASE_LABEL: Record<string, string> = {
  queued: "W kolejce",
  scouting: "Analiza repozytorium",
  planning: "Planowanie etapów",
  executing: "Pisanie kodu",
  verifying: "Uruchamianie testów",
  debugging: "Naprawa błędów i zmiana strategii",
  reviewing: "Niezależna recenzja kodu",
  waiting_approval: "Wymagana Twoja decyzja",
  completed: "Zakończono sukcesem (PASS)",
  paused: "Wstrzymano (zapisany checkpoint)",
  blocked: "Zablokowano (BLOCKED)",
  failed: "Błąd wykonania (FAIL)",
};

const TIER_LABEL: Record<string, string> = {
  local_free: "Tier 1 · Lokalny (0 USD)",
  api_free: "Tier 2 · Darmowe API (0 USD)",
  promo_credits: "Tier 3 · Kredyty promocyjne (limit)",
};

const TEAM_LABEL: Record<string, string> = {
  lean_2_agent: "Lekki zespół (2–3 role)",
  disciplined_4_role: "Zespół 4-rolny (Plan → Kod → Test → Recenzja)",
  specialist_squad: "Zespół specjalistyczny (z eskalacją)",
  competitive_dual_worktree: "Tryb konkurencyjny (2 worktree)",
};

const DIFFICULTY_LABEL: Record<string, string> = {
  simple: "Proste",
  medium: "Średnie",
  hard: "Trudne",
};

const STEP_ICON: Record<string, string> = {
  pending: "○",
  active: "⏳",
  done: "✅",
  failed: "⚠",
};

const LADDER_STAGES = [
  { id: "zakres", label: "Zakres", filterStep: "" },
  { id: "worktree", label: "Worktree", filterStep: "worktree" },
  { id: "diff", label: "Diff", filterStep: "diff" },
  { id: "typecheck", label: "Typecheck", filterStep: "typecheck" },
  { id: "testy", label: "Testy", filterStep: "test" },
  { id: "werdykt", label: "Werdykt", filterStep: "verify" },
] as const;

const EXAMPLES = [
  "Napraw wykryte błędy w testach i dodaj brakujący test regresyjny",
  "Dodaj walidację danych wejściowych w module API i sprawdź testami",
  "Zbuduj nowy moduł pomocniczy z kompletem testów jednostkowych",
];

const PROVIDER_STATUS_PL: Record<string, string> = {
  ready: "Gotowy (0 PLN)",
  offline: "Wyłączony",
  untested: "Brak modeli",
  not_configured: "Brak klucza",
  auth_error: "Błąd klucza (401/403)",
  billing_quarantine: "Brak kredytów (402)",
  blocked_by_policy: "Zablokowany (koszt)",
  blocked_by_privacy: "Zablokowany (prywatność)",
  retired: "Wycofany (07.2026)",
  cooldown: "Chwilowy limit (429)",
};

const PRIVACY_POLICY_PL: Record<RepoPrivacyPolicy, string> = {
  eea_safe_free: "EOG Safe Free (domyślny)",
  public_sandbox: "Public Sandbox (pełna darmowa pula)",
  private_client_repo: "Private Client Repo (tylko lokalna Ollama)",
};

const DAEMON_STATUS_PL: Record<string, string> = {
  QUEUED: "W kolejce",
  RUNNING: "Pracuje w worktree…",
  READY_TO_APPLY: "Gotowe do zastosowania",
  NO_CHANGES: "Bez zmian",
  QUARANTINED_SAFE: "Kwarantanna (wykryto błąd)",
  APPLIED: "Zastosowane",
  DISCARDED: "Odrzucone",
  FAILED: "Błąd (zabezpieczono repo)",
};

interface EngineCardDef {
  id: ForgeHarnessId;
  icon: string;
  name: string;
  desc: string;
  cost: string;
  proto: string;
  defaultMode: ForgeHarnessMode;
  ultra?: boolean;
}

const ENGINE_CARDS: EngineCardDef[] = [
  {
    id: "forge_free_mesh",
    icon: "⚡",
    name: "Free Autopilot (0.00 PLN)",
    desc: "4-rolny Autopilot: NVIDIA Qwen4-35B ×2, Nemotron-3.5, Cohere Command-A, worktree i testy.",
    cost: "0.00 PLN",
    proto: "WORKTREE",
    defaultMode: "write",
  },
  {
    id: "antigravity",
    icon: "🛸",
    name: "Antigravity CLI (agy)",
    desc: "Google AI Ultra — Gemini 4 Neon / Hydrogen / Orchestrator (ACP + stream-json).",
    cost: "ULTRA",
    proto: "ACP+JSONL",
    defaultMode: "read_only",
    ultra: true,
  },
  {
    id: "claude_ultra",
    icon: "👑",
    name: "Claude Opus 5.5 (Ultra)",
    desc: "Natywny Claude Opus 5.5 / Sonnet 5.5 z Twojej sesji Google AI Ultra — działa od razu!",
    cost: "ULTRA",
    proto: "ACP+JSONL",
    defaultMode: "read_only",
    ultra: true,
  },
  {
    id: "codex",
    icon: "🧠",
    name: "OpenAI Codex CLI",
    desc: "Subskrypcja ChatGPT — `codex exec --json` oraz `codex review` do recenzji diffa.",
    cost: "CHATGPT SUB",
    proto: "JSONL",
    defaultMode: "read_only",
  },
  {
    id: "gemini_cli",
    icon: "♊",
    name: "Gemini CLI / Ultra Bridge",
    desc: "Gemini 3.8 Flash API (EOG) lub automatyczne delegowanie pełnego zadania przez `agy`.",
    cost: "0.00 PLN",
    proto: "STREAM-JSON",
    defaultMode: "read_only",
  },
  {
    id: "opencode",
    icon: "🟢",
    name: "OpenCode Free Agent",
    desc: "100% darmowy agent CLI na NVIDIA NIM (`qwen/qwen4-35b-a3b`), klucz tylko w RAM.",
    cost: "0.00 PLN",
    proto: "ACP+JSON",
    defaultMode: "read_only",
  },
  {
    id: "qwen_code",
    icon: "🐉",
    name: "Qwen Code Free (0.00 PLN)",
    desc: "Nowe CLI `@qwen-code/qwen-code` podpięte za darmo do puli NVIDIA NIM w RAM.",
    cost: "0.00 PLN",
    proto: "STREAM-JSON",
    defaultMode: "read_only",
  },
  {
    id: "claude_code",
    icon: "🟣",
    name: "Claude Code (OAuth)",
    desc: "Bezpośrednie CLI Anthropic — status sesji i 1-klik logowanie OAuth w Google Chrome.",
    cost: "CLAUDE OAUTH",
    proto: "STREAM-JSON",
    defaultMode: "read_only",
  },
  {
    id: "arena",
    icon: "⚔️",
    name: "Arena Multi-Agent",
    desc: "Równoległe porównanie do 3 gotowych silników na jednym zadaniu w trybie read-only.",
    cost: "PORÓWNANIE",
    proto: "PARALLEL",
    defaultMode: "read_only",
  },
];

const FREE_CREATION_PRESETS: Array<{ label: string; engine: ForgeHarnessId; mode: ForgeHarnessMode; prompt: string }> = [
  {
    label: "✨ Stwórz moduł / komponent",
    engine: "forge_free_mesh",
    mode: "write",
    prompt: "Stwórz nowy, czysty i w pełni przetestowany moduł pomocniczy zgodny z ES2019 wraz z testami jednostkowymi.",
  },
  {
    label: "🐛 Napraw błąd + dopisz test",
    engine: "forge_free_mesh",
    mode: "write",
    prompt: "Zdiagnozuj wykryte błędy w repozytorium, napraw przyczynę źródłową i dopisz test regresyjny.",
  },
  {
    label: "🔍 Code Review zmian (Codex)",
    engine: "codex",
    mode: "review",
    prompt: "Przeprowadź rzetelny przegląd ostatnich zmian Git pod kątem błędów logicznych, bezpieczeństwa i czytelności.",
  },
  {
    label: "🧹 Zrefaktoryzuj na czysty kod",
    engine: "opencode",
    mode: "read_only",
    prompt: "Wskaż 3 najważniejsze miejsca do uproszczenia i zaproponuj konkretny, bezpieczny plan refaktoryzacji.",
  },
  {
    label: "🛡 Audyt bezpieczeństwa",
    engine: "antigravity",
    mode: "read_only",
    prompt: "Sprawdź bieżące repozytorium pod kątem wycieków sekretów, bezpiecznych środowisk podprocesów i potencjalnych podatności.",
  },
  {
    label: "⚔️ Porównaj w Arenie 3 modeli",
    engine: "arena",
    mode: "read_only",
    prompt: "Zaproponuj architekturę lekkiego modułu cache z limitem rozmiaru i TTL — porównaj podejścia i podaj wady/zalety.",
  },
];

function isRunActive(status?: string): boolean {
  return status === "queued" || status === "scouting" || status === "planning"
    || status === "executing" || status === "verifying" || status === "debugging" || status === "reviewing";
}

function formatDurationLimit(ms?: number): string {
  if (!ms || ms <= 0) return "domyślny";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  return `${Math.round(sec / 60)} min`;
}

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
    `<<<<<<< SEARCH`,
    `// Plik: ${opp.sourceFile}`,
    `// Zidentyfikowany obszar (${opp.kind}): ${opp.title}`,
    `=======`,
    `// Rekomendowany refaktoring (${opp.estimatedGain})`,
    `// Ryzyko: ${opp.riskLevel} · Metoda testu: ${opp.testMethod}`,
    `>>>>>>> REPLACE`,
  ].join("\n");
}

export default function ForgeWorkspace({ onClose, standalone = false }: { onClose: () => void; standalone?: boolean }) {
  const [centerTab, setCenterTab] = usePersistentState<"diff" | "plan" | "memory">("forge", "tab", "diff");
  const [evolutionTab, setEvolutionTab] = usePersistentState<"backlog" | "shadow" | "opportunity">(
    "forge",
    "evolutionTab",
    "backlog",
  );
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
  const [focusSection, setFocusSection] = useState<"all" | "foundry" | "inspector" | "evolution">("all");
  const [showAccounts, setShowAccounts] = useState<boolean>(true);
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
  const [expandedTest, setExpandedTest] = useState<Record<string, boolean>>({});
  const [showAttempts, setShowAttempts] = useState(false);
  const [notice, setNotice] = useState("");

  // Stan 3-strefowego Cockpitu Omni (JSONL Flight Recorder, Live-Patch, Backlog, Shadow Mode, Opportunity Engine)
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
  } | null>(null);
  const [applyingPatch, setApplyingPatch] = useState(false);

  const [fixInput, setFixInput] = useState("");
  const [backlogItems, setBacklogItems] = useState<ForgeBacklogRecord[]>(() => normalizeBacklogFromCache());
  const [expandedSnapId, setExpandedSnapId] = useState<number | null>(null);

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
    if (blRes.ok && Array.isArray(blRes.result)) {
      setBacklogItems(blRes.result);
    } else {
      setBacklogItems(normalizeBacklogFromCache());
    }
    if (gapsRes.ok && Array.isArray(gapsRes.result)) {
      setGapsList(gapsRes.result);
    }
    if (genRes.ok && Array.isArray(genRes.result)) {
      setGenomeRules(genRes.result);
    }
    if (shRes.ok && Array.isArray(shRes.result)) {
      setShadowCards(shRes.result);
    }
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
      if (!cancelled) {
        setActiveTraceBundle(res.ok && res.result ? res.result : localMatch);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedTraceId, traces]);

  const refreshState = useCallback(async (targetRepo?: string, policy: ForgeCostPolicy = costPolicy) => {
    void refreshOmniCockpit();
    try {
      const sess = await connectForge();
      setConnected(true);
      setConnError("");
      const resolvedRepo = (targetRepo ?? repoPath) || sess.defaultRepoRoot;
      if (!repoPath && resolvedRepo) setRepoPath(resolvedRepo);

      const [provRes, runsRes, memRes, hRes, gRes, dRes, catRes] = await Promise.all([
        getForgeProviders(policy, resolvedRepo),
        listForgeRuns(resolvedRepo),
        getForgeMemory(resolvedRepo),
        getForgeHarnessesStatus(resolvedRepo).catch(() => null),
        getForgeGuardrails(resolvedRepo).catch(() => null),
        listForgeDaemonJobs().catch(() => null),
        getForgeModelCatalog().catch(() => null),
      ]);
      setHardware(provRes.hardware);
      setProviders(provRes.providers);
      setRuns(runsRes.runs);
      setMemory(memRes.memory);
      if (hRes && hRes.ok) {
        setHarnesses(hRes.harnesses || []);
        setAccounts(hRes.accounts || []);
      }
      if (gRes && gRes.ok && gRes.config) {
        setGuardrails(gRes.config);
        setCustomGuardText(gRes.config.customPromptText || "");
      }
      if (dRes && dRes.ok) {
        setDaemonJobs(dRes.jobs || []);
      }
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

  // Natychmiastowy podgląd Auto-Routera Złożoności + precyzyjne dociąganie z backendu Forge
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

  const handlePickCatalogModel = (item: ForgeModelCatalogItem) => {
    setAutoRouterEnabled(false);
    setSelectedEngine(item.engine);
    if (item.agyModel) setAgyModel(item.agyModel);
    if (item.engine === "codex") setEngineMode("review");
    else if (item.engine === "arena") setEngineMode("read_only");
    else setEngineMode("write");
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

  const handleDaemonApply = async (jobId: string) => {
    try {
      const res = await applyForgeDaemonJob(jobId);
      if (res.ok) {
        setNotice(`Zastosowano zmiany z worktree (${res.appliedCount || 0} plik(ów)).`);
      } else {
        setNotice(res.error || "Nie udało się zastosować zmian.");
      }
      const list = await listForgeDaemonJobs().catch(() => null);
      if (list && list.ok) setDaemonJobs(list.jobs || []);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Błąd stosowania łatki.");
    }
  };

  const handleDaemonDiscard = async (jobId: string) => {
    try {
      await discardForgeDaemonJob(jobId);
      setNotice("Odrzucono zadanie — izolowane worktree zostało posprzątane.");
      const list = await listForgeDaemonJobs().catch(() => null);
      if (list && list.ok) setDaemonJobs(list.jobs || []);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Błąd odrzucania zadania.");
    }
  };

  const handleOpenStandaloneWindow = async () => {
    const res = await openForgeWindowOnPc();
    if (res.ok) {
      setNotice(res.reused ? "Przywrócono osobne okno Jarvis Forge IDE." : "Otwarto Jarvis Forge 9.0 w osobnym oknie IDE.");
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
        if (res.gitDiff && res.gitDiff.trim()) {
          setDiffOverride({
            label: `${res.resolvedEngine || effectiveEngine} — zmiany robocze`,
            content: res.gitDiff,
            patchMode: "READY_TO_APPLY",
          });
        }
        if (res.ok) {
          setNotice(`Silnik ${res.resolvedEngine || effectiveEngine} zakończył pracę.`);
        } else {
          setNotice(res.error || res.stderr || `Silnik ${effectiveEngine} zakończył z błędem.`);
        }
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
      const started = await startAutopilotRun({
        goal: g,
        repoPath: repoPath.trim() || undefined,
        costPolicy: effectivePolicy,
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
      setNotice(
        decision === "approve"
          ? "Zatwierdzono — Autopilot wznawia wykonanie zadania."
          : "Odrzucono — zadanie zostało bezpiecznie zablokowane bez zmian w kodzie.",
      );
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
      setNotice(e instanceof Error ? e.message : "Nie udało się wznowić zadania z checkpointu.");
    }
  };

  const handleRollback = async () => {
    if (diffOverride && !activeRun) {
      setDiffOverride(null);
      setNotice("Zamknięto podgląd łatki w inspektorze.");
      return;
    }
    if (!activeRun) return;
    try {
      const res = await rollbackForgeRunClient(activeRun.id, activeRun.repoRoot);
      setNotice(`Wycofano zmiany: przywrócono ${res.rollback.restoredCount} plik(ów).`);
      const updated = await getForgeRun(activeRun.id, activeRun.repoRoot).catch(() => null);
      if (updated) {
        setActiveRun(updated.run);
        setRuns((prev) => [updated.run, ...prev.filter((r) => r.id !== updated.run.id)]);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Nie udało się wycofać zmian.");
    }
  };

  const handleCaptureFixSubmit = async () => {
    const text = fixInput.trim();
    if (!text) return;
    const clean = text.replace(/^\/fix\s+/i, "").replace(/^(?:zapisz\s+(?:w\s+)?)?do\s+poprawy\s*[:-]?\s*/i, "").trim() || text;
    const snapshot = captureContextSnapshot();
    saveCachedFix(clean, snapshot);
    setFixInput("");
    if (hasDesktopOmniBridge()) {
      const res = await omniInvoke<{ id?: number }>("forge.captureFix", {
        description: clean,
        snapshot,
      });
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

  const handleApplyLivePatch = async () => {
    if (!diffOverride?.worktreePath || !diffOverride.files || applyingPatch) return;
    setApplyingPatch(true);
    try {
      const res = await omniInvoke<{ applied?: boolean; patchClass?: string; appliedFiles?: string[] }>(
        "forge.applyLivePatch",
        {
          worktreePath: diffOverride.worktreePath,
          files: diffOverride.files.map((f) => f.path),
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
  };

  const activeBusy = isRunActive(activeRun?.status);
  const needsUserDecision = Boolean(
    activeRun && (activeRun.status === "waiting_approval" || activeRun.pendingDecision?.required),
  );
  const passedTestsCount = (activeRun?.testResults || []).filter((t) => t.ok).length;
  const totalTestsCount = (activeRun?.testResults || []).length;
  const attemptsList = activeRun?.attemptHistory || [];
  const verdictLabel = activeRun?.verdict || (
    activeRun?.status === "completed"
      ? "PASS"
      : activeRun?.status === "waiting_approval"
        ? "WAITING_APPROVAL"
        : activeRun?.status === "paused"
          ? "PAUSED"
          : activeRun?.status === "blocked"
            ? "BLOCKED"
            : null
  );

  const selectedFile =
    (activeRun?.modifiedFiles || []).find((f) => f.path === selectedFilePath) ||
    (activeRun?.modifiedFiles || [])[0] ||
    null;

  const displayedDiffText = useMemo(() => {
    if (diffOverride) return diffOverride.content;
    if (selectedFile?.diff) return selectedFile.diff;
    const traceDiff = activeTraceBundle?.execution?.find((e) => Boolean(e.gitDiff))?.gitDiff || "";
    return traceDiff;
  }, [diffOverride, selectedFile, activeTraceBundle]);

  const diffStats = useMemo(() => computeDiffStats(displayedDiffText), [displayedDiffText]);

  const filteredExecutionEntries = useMemo(() => {
    const entries = activeTraceBundle?.execution || [];
    const stageDef = LADDER_STAGES.find((s) => s.id === selectedLadderId);
    return entries.filter((entry) => {
      if (errorsOnlyFilter && entry.exitCode === 0 && !entry.stderr) return false;
      if (stageDef && stageDef.filterStep && selectedLadderId !== "zakres") {
        const stepLower = String(entry.step || "").toLowerCase();
        if (
          selectedLadderId === "werdykt" ||
          stepLower.indexOf(stageDef.filterStep) !== -1 ||
          entries.length === 1
        ) {
          return true;
        }
        return false;
      }
      return true;
    });
  }, [activeTraceBundle, selectedLadderId, errorsOnlyFilter]);

  const hasExecutionFailure = Boolean(
    activeTraceBundle?.execution?.some((e) => e.exitCode !== 0),
  );
  const watchdogClassification = diffOverride?.patchMode
    || (selectedFile?.path && /^(electron|portable|launcher)\//.test(selectedFile.path)
      ? "READY_TO_APPLY"
      : "HOT_SWAP_READY");

  const toolbar = (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <input
        type="text"
        aria-label="Katalog repozytorium"
        value={repoPath}
        onChange={(e) => setRepoPath(e.target.value)}
        placeholder="Ścieżka repozytorium…"
        style={{ width: 190, height: 30, fontSize: 12, padding: "0 8px" }}
      />
      <button
        type="button"
        className="ows-tool-btn"
        onClick={() => {
          const next: ForgeCostPolicy = costPolicy === "zero_cost" ? "local_only" : "zero_cost";
          setCostPolicy(next);
          void refreshState(repoPath, next);
        }}
      >
        {costPolicy === "zero_cost" ? "🛡 0.00 PLN (Auto)" : "💻 Tylko Ollama"}
      </button>
      <button type="button" className="ows-tool-btn" onClick={() => void refreshState()}>
        <RefreshCw size={13} /> <span>Odśwież</span>
      </button>
      <span className={`ows-badge ${connected ? "is-ok" : "is-warn"}`}>
        {connected ? `Online · ${readyCount} modeli` : "Tryb Omni Lokalny"}
      </span>
    </div>
  );

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <p className="ows-pane-section-title">
          <FolderGit2 size={12} style={{ verticalAlign: "middle" }} /> Zmienione pliki ({activeRun?.modifiedFiles.length || 0})
        </p>
        {!activeRun || activeRun.modifiedFiles.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5 }}>Brak zmodyfikowanych plików w bieżącej misji.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {activeRun.modifiedFiles.map((f) => (
              <button
                key={f.path}
                type="button"
                className={`ows-list-btn${selectedFile?.path === f.path ? " is-selected" : ""}`}
                onClick={() => {
                  setDiffOverride(null);
                  setSelectedFilePath(f.path);
                  setCenterTab("diff");
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  <FileCode2 size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  {f.path}
                </span>
                <span className={`ows-badge ${f.syntaxOk ? "is-ok" : "is-danger"}`}>
                  {f.syntaxOk ? "OK" : "ERR"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="ows-pane-section-title">
          <Layers size={12} style={{ verticalAlign: "middle" }} /> Ślady JSONL ({traces.length})
        </p>
        {traces.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5 }}>Brak śladów Flight Recordera.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {traces.slice(0, 10).map((tr) => (
              <button
                key={tr.traceId}
                type="button"
                className={`ows-list-btn ots-tabular${selectedTraceId === tr.traceId ? " is-selected" : ""}`}
                onClick={() => setSelectedTraceId(tr.traceId)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {tr.traceId}
                </span>
                <span className="ows-badge ots-tabular">{tr.execution.length}e</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="ows-pane-section-title">
          <History size={12} style={{ verticalAlign: "middle" }} /> Historia misji ({runs.length})
        </p>
        {runs.length === 0 ? (
          <p className="muted" style={{ fontSize: 11.5 }}>Brak zapisanych przebiegów Autopilota.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {runs.slice(0, 12).map((r) => (
              <button
                key={r.id}
                type="button"
                className={`ows-list-btn${activeRun?.id === r.id ? " is-selected" : ""}`}
                onClick={() => setActiveRun(r)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.goal}
                </span>
                <span className="ows-badge ots-tabular">{r.progressPct}%</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Inspektor Agenta i Pamięci</p>

      {activeRun ? (
        <div className="journal-card" style={{ padding: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
            {activeRun.activeRole || "JARVIS Forge"}
          </div>
          <div className="muted" style={{ fontSize: 11.5 }}>
            Model: <code>{activeRun.activeExecutor ? `${activeRun.activeExecutor.provider}/${activeRun.activeExecutor.model}` : "automatyczny"}</code>
          </div>
          <div className="muted ots-tabular" style={{ fontSize: 11.5, marginTop: 4 }}>
            Postęp: {activeRun.progressPct}% ({activeRun.iteration}/{activeRun.maxIterations}) · limit {formatDurationLimit(activeRun.maxDurationMs)}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
            {activeRun.difficulty && (
              <span className="ows-badge">{DIFFICULTY_LABEL[activeRun.difficulty.level] || activeRun.difficulty.level}</span>
            )}
            {activeRun.activeIntelligenceTier && (
              <span className="ows-badge is-accent">{TIER_LABEL[activeRun.activeIntelligenceTier] || activeRun.activeIntelligenceTier}</span>
            )}
            {activeRun.teamComposition && (
              <span className="ows-badge">{TEAM_LABEL[activeRun.teamComposition.teamPattern] || activeRun.teamComposition.teamPattern}</span>
            )}
            {activeRun.worktreePath && <span className="ows-badge is-ok">worktree</span>}
          </div>
        </div>
      ) : (
        <div className="ots-surface-work" style={{ fontSize: 11.5 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>OwnerExpectationGenome ({genomeRules.length})</div>
          {genomeRules.slice(0, 3).map((r) => (
            <div key={r.key} className="muted" style={{ marginBottom: 4 }}>
              • {r.ruleText}
            </div>
          ))}
        </div>
      )}

      <details className="ows-inspector-group" open>
        <summary>Dostawcy i Sprzęt ({providers.length})</summary>
        {hardware && (
          <div className="muted ots-tabular" style={{ fontSize: 11.5, marginTop: 6 }}>
            {hardware.cpuCores} vCPU · {hardware.totalRamGb} GB RAM ({hardware.freeRamGb} GB wolne) · {hardware.localStrategy}
          </div>
        )}
        <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
          {providers.map((p) => (
            <div key={p.id} className="fmf-provider-row" style={{ fontSize: 11.5, padding: "6px 8px", border: "1px solid var(--oss-line)", borderRadius: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
                <b>{p.label}{p.keyPoolSize && p.keyPoolSize > 1 ? ` (×${p.keyPoolSize})` : ""}</b>
                <span className={`ows-badge ${p.status === "ready" ? "is-ok" : "is-warn"}`}>
                  {PROVIDER_STATUS_PL[p.status] || p.status}
                </span>
              </div>
              <div className="muted" style={{ fontSize: 11 }}>{p.defaultModel} · {p.costTier}</div>
            </div>
          ))}
        </div>
      </details>

      {memory && (
        <details className="ows-inspector-group">
          <summary>Pamięć lekcji ({memory.lessons.length}) i ADR ({memory.decisions.length})</summary>
          <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
            {memory.lessons.slice(0, 5).map((l) => (
              <div key={l.id} style={{ fontSize: 11.5 }}>
                <b>[{l.id}]</b> {l.fixSummary}
              </div>
            ))}
            {memory.decisions.slice(0, 4).map((d) => (
              <div key={d.id} className="muted" style={{ fontSize: 11 }}>
                📌 {d.title}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );

  const bottomDrawer = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <Terminal size={14} />
          <strong className="ots-tabular">Wyniki testów ({passedTestsCount}/{totalTestsCount} PASS)</strong>
        </div>
        {!activeRun || activeRun.testResults.length === 0 ? (
          <p className="muted" style={{ fontSize: 12 }}>Brak wyników testów dla wybranego przebiegu.</p>
        ) : (
          <div style={{ display: "grid", gap: 6 }}>
            {activeRun.testResults.map((t, idx) => {
              const key = `${t.command}-${idx}`;
              return (
                <div key={key} className="forge-subcard">
                  <div className="forge-row-between">
                    <span className="ots-tabular">{t.ok ? "✅" : "❌"} <code>{t.command}</code> <span className="muted">(exit {t.code}, {t.durationMs} ms)</span></span>
                    <button type="button" className="chip" onClick={() => setExpandedTest((p) => ({ ...p, [key]: !p[key] }))}>
                      {expandedTest[key] ? "Ukryj log" : "Pokaż log"}
                    </button>
                  </div>
                  {expandedTest[key] && <pre className="forge-pre">{t.output || "(brak wyjścia)"}</pre>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <strong style={{ display: "block", marginBottom: 6 }}>Dziennik działań agentów ({activeRun?.recentActions.length || 0})</strong>
        {!activeRun || activeRun.recentActions.length === 0 ? (
          <p className="muted" style={{ fontSize: 12 }}>Dziennik pojawi się po starcie wykonania.</p>
        ) : (
          <div className="forge-log">
            {activeRun.recentActions.slice(0, 12).map((a, idx) => (
              <div key={`${a.at}-${idx}`} className="forge-log-row">
                <span className="muted ots-tabular">{a.at.slice(11, 19)}</span>
                <span className="forge-role-tag">{a.role}</span>
                <span>{a.ok ? "•" : "⚠"} {a.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const workspaceBody = (
      <WorkspaceLayout
        moduleId="forge"
        title="Jarvis Forge IDE"
        subtitle={activeRun ? `${PHASE_LABEL[activeRun.status] || activeRun.status} · ${activeRun.progressPct}%` : (matrixTheme ? "Matrix Cyber-Foundry 9.0 · 0.00 PLN" : "Obsidian Tactical Studio · 0.00 PLN")}
        breadcrumbs={["JARVIS", "Pulpit & Forge", "Jarvis Forge"]}
        saveStatus={goal.trim() || fixInput.trim() ? "dirty" : "saved"}
        leftLabel="Pliki i Historia"
        rightLabel="Agent i Pamięć"
        bottomLabel="Terminal i Testy"
        defaultPanes={{ left: 265, right: 300, bottom: 185 }}
        toolbar={toolbar}
        left={leftPane}
        right={rightPane}
        bottom={bottomDrawer}
        onClose={onClose}
      >
        <div className="ots-forge-cockpit">
          {/* Nagłówek Hero: Matrix Sovereign Cyber-Foundry */}
          <MatrixRainHeader
            matrixTheme={matrixTheme}
            rainPaused={rainPaused}
            harnessesReady={harnessesReadyCount}
            harnessesTotal={harnesses.length || 7}
            accountsConnected={accountsConnectedCount}
            accountsTotal={accounts.length || 10}
            freeProvidersReady={readyCount}
            checkingAccounts={checkingAccounts}
            standalone={standalone}
            onToggleMatrixTheme={() => setMatrixTheme(!matrixTheme)}
            onToggleRainPaused={() => setRainPaused(!rainPaused)}
            onVerifyAccounts={() => void handleVerifyAccounts()}
            onOpenStandaloneWindow={() => void handleOpenStandaloneWindow()}
          />

          {/* Pasek Żywych Statusów Systemowych Forge 9.0 */}
          <div className="fmf-status-strip" data-testid="forge-live-status-strip">
            <div className="fmf-status-tile">
              <span className="fmf-status-label">Serwer & Prywatność</span>
              <span className="fmf-status-value">
                {connected ? "🟢 :3220 Online" : "🟡 Tryb Lokalny"} · {PRIVACY_POLICY_PL[guardrails?.repoPrivacyPolicy || "eea_safe_free"]}
              </span>
            </div>
            <div className="fmf-status-tile">
              <span className="fmf-status-label">Limity Darmowych API</span>
              <span className="fmf-status-value ots-tabular">
                NIM ×{nvProvider?.keyPoolSize || 0}
                {nvProvider?.rateLimit?.remainingRequests ? ` · req:${nvProvider.rateLimit.remainingRequests}` : ""}
                {cfProvider?.cloudflareNeurons ? ` · CF ${cfProvider.cloudflareNeurons.used}/${cfProvider.cloudflareNeurons.limit}` : " · 0.00 PLN"}
              </span>
            </div>
            <div className="fmf-status-tile">
              <span className="fmf-status-label">Demon Pracy w Tle (Worktree)</span>
              <span className="fmf-status-value ots-tabular">
                {daemonRunningCount} pracuje · {daemonReadyCount} gotowe do zastosowania
              </span>
            </div>
            <div className="fmf-status-tile">
              <span className="fmf-status-label">Stałe Prompty Ochronne</span>
              <span className="fmf-status-value ots-tabular">
                🛡 {activeGuardRulesCount}/{guardrails?.rules.length || 5} reguł aktywnych
              </span>
            </div>
          </div>

          {/* Stały Pasek Pulsu Systemu + Przełącznik Trybu Skupienia */}
          <div className="fmf-focus-bar">
            <div className="fmf-focus-tabs" role="tablist" aria-label="Widoki Jarvis Forge">
              <button type="button" role="tab" aria-selected={focusSection === "all"} className={`fmf-focus-tab${focusSection === "all" ? " is-active" : ""}`} onClick={() => setFocusSection("all")}>
                Pełne Studio
              </button>
              <button type="button" role="tab" aria-selected={focusSection === "foundry"} className={`fmf-focus-tab${focusSection === "foundry" ? " is-active" : ""}`} onClick={() => setFocusSection("foundry")}>
                Kuźnia Kodowania
              </button>
              <button type="button" role="tab" aria-selected={focusSection === "inspector"} className={`fmf-focus-tab${focusSection === "inspector" ? " is-active" : ""}`} onClick={() => setFocusSection("inspector")}>
                Ślady i Diff
              </button>
              <button type="button" role="tab" aria-selected={focusSection === "evolution"} className={`fmf-focus-tab${focusSection === "evolution" ? " is-active" : ""}`} onClick={() => setFocusSection("evolution")}>
                Centrum Ewolucji
              </button>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" className="fmf-btn" onClick={() => setShowModelGuide((v) => !v)} data-testid="forge-toggle-model-guide-btn">
                {showModelGuide ? "Ukryj przewodnik modeli" : `📚 Modele: który do czego (${modelCatalog.length})`}
              </button>
              <button type="button" className="fmf-btn" onClick={() => setShowGuardrails((v) => !v)} data-testid="forge-toggle-guardrails-btn">
                {showGuardrails ? "Ukryj prompty ochronne" : `🛡 Prompty ochronne (${activeGuardRulesCount})`}
              </button>
              <button type="button" className="fmf-btn" onClick={() => setShowAccounts((v) => !v)} data-testid="forge-toggle-accounts-btn">
                {showAccounts ? "Ukryj konta" : `Pokaż konta (${accountsConnectedCount}/${accounts.length || 10})`}
              </button>
            </div>
          </div>

          {/* Panel Stałych Promptów Ochronnych dla Darmowych Modeli */}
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
                  style={{ height: 32, fontSize: 12, padding: "0 10px", borderRadius: 7 }}
                >
                  <option value="eea_safe_free">EOG Safe Free (domyślny — zalecany w PL)</option>
                  <option value="public_sandbox">Public Sandbox (pełna darmowa pula)</option>
                  <option value="private_client_repo">Private Client Repo (tylko lokalna Ollama)</option>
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
                        const nextEnabled = (guardrails?.rules || [])
                          .filter((r) => (r.id === rule.id ? !r.enabled : r.enabled))
                          .map((r) => r.id);
                        void handleSaveGuardrails({ enabledRuleIds: nextEnabled });
                      }}
                    />
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 700 }}>{rule.label}</div>
                      <div className="fmf-account-sub">{rule.description}</div>
                    </div>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <textarea
                  className="ta forge-goal-ta"
                  style={{ flex: "1 1 320px", minHeight: 48 }}
                  aria-label="Własna stała instrukcja projektowa"
                  value={customGuardText}
                  onChange={(e) => setCustomGuardText(e.target.value)}
                  placeholder="Własna stała instrukcja doklejana do każdego darmowego modelu (np. zawsze używaj TypeScript strict)…"
                />
                <button
                  type="button"
                  className="fmf-btn fmf-btn-primary"
                  disabled={savingGuards || !connected}
                  onClick={() => void handleSaveGuardrails({ customPromptText: customGuardText })}
                  data-testid="forge-save-guardrails-btn"
                >
                  {savingGuards ? "Zapisuję…" : "Zapisz reguły"}
                </button>
              </div>
            </section>
          )}

          <ZeroCostTelemetryRibbon compact />

          {!connected && (
            <div className="ots-surface-work" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5 }}>
                {connError || "Serwer Autopilota Forge jest wyłączony (aktywny lokalny Cockpit Omni SQLite/JSONL)."}
              </span>
              <button type="button" className="ots-ribbon-btn" onClick={() => void refreshState()}>
                ↻ Połącz Autopilot
              </button>
            </div>
          )}

          {/* Pasek Kont i Integracji (Google, Antigravity, Codex, NVIDIA NIM, Cohere, Claude) */}
          {showAccounts && (
            <section className="fmf-section-card" aria-label="Połączone konta i klucze API" data-testid="forge-accounts-bar">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">KONTA I AUTORYZACJA · ZERO WYCIECKU SEKRETÓW</div>
                  <div className="fmf-section-title">Status logowania wszystkich środowisk</div>
                </div>
                <span className="fmf-badge is-ok">
                  {accountsConnectedCount}/{accounts.length || 8} POŁĄCZONE
                </span>
              </div>
              {accounts.length === 0 ? (
                <div className="fmf-account-sub">
                  Po połączeniu z serwerem Forge (:3220) zobaczysz tu żywy status kont: Google OAuth, Antigravity Ultra, OpenAI Codex, NVIDIA NIM (×2), Cohere, OpenCode i Claude Code.
                </div>
              ) : (
                <div className="fmf-accounts-grid">
                  {accounts.map((acc) => {
                    const cardCls = acc.connected
                      ? "fmf-account-card is-connected"
                      : acc.status === "billing_quarantine"
                        ? "fmf-account-card is-quarantine"
                        : "fmf-account-card";
                    const badgeCls = acc.connected
                      ? "fmf-badge is-ok"
                      : acc.status === "billing_quarantine"
                        ? "fmf-badge is-warn"
                        : "fmf-badge is-danger";
                    return (
                      <div key={acc.id} className={cardCls}>
                        <div className="fmf-account-head">
                          <span>{acc.label}</span>
                          <span className={badgeCls}>{acc.costBadge}</span>
                        </div>
                        <div className="fmf-account-sub">{acc.accountLabel}</div>
                        <div className="fmf-account-sub">{acc.detail}</div>
                        {!acc.connected && acc.canLoginInteractive && acc.loginHarnessId && (
                          <button
                            type="button"
                            className="fmf-btn fmf-btn-primary"
                            style={{ marginTop: 4, minHeight: 30, padding: "4px 10px", fontSize: 11.5 }}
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
              )}
            </section>
          )}

          {/* Pasek Auto-Routera Złożoności (Forge 10.0) */}
          {(focusSection === "all" || focusSection === "foundry") && (
            <section className="fmf-section-card fmf-router-card" aria-label="Auto-Router Złożoności Modeli" data-testid="forge-auto-router-bar">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">FORGE 10.0 · INTELIGENTNY DOBÓR MODELU WG TRUDNOŚCI</div>
                  <div className="fmf-section-title">
                    {autoRouterEnabled ? "🧭 Auto-Router Złożoności: AKTYWNY" : "🎯 Tryb ręcznego wyboru silnika"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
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
                    onClick={() => setPreferZeroCostRouter((v) => !v)}
                    data-testid="forge-zero-cost-router-toggle"
                  >
                    {preferZeroCostRouter ? "💸 Tylko 0.00 PLN: WŁ." : "💸 Tryb 0.00 PLN (WYŁ.)"}
                  </button>
                </div>
              </div>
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
                <div style={{ fontSize: 13.5, color: "#f8fafc", fontWeight: 700 }}>
                  Dobrany model: <span>{liveRoute.recommended.title}</span>
                </div>
                <div className="fmf-account-sub">
                  <strong>Dlaczego:</strong> {liveRoute.recommended.reasonPl}
                </div>
                {!autoRouterEnabled && (
                  <div className="fmf-account-sub" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span>Aktualnie wymuszasz ręcznie: <strong>{ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name || selectedEngine}</strong>.</span>
                    <button
                      type="button"
                      className="fmf-preset-chip"
                      onClick={() => {
                        setSelectedEngine(liveRoute.recommended.engine);
                        setEngineMode(liveRoute.recommended.mode);
                        if (liveRoute.recommended.agyModel) setAgyModel(liveRoute.recommended.agyModel);
                        setAutoRouterEnabled(true);
                      }}
                    >
                      Użyj rekomendacji
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Przewodnik Wyboru Modeli: „Który model do czego?” */}
          {showModelGuide && (
            <section className="fmf-section-card" aria-label="Przewodnik wyboru modeli Forge" data-testid="forge-model-guide-panel">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">PORADNIK INŻYNIERSKI · KTÓRY MODEL DO CZEGO</div>
                  <div className="fmf-section-title">Katalog 11 profili modeli w Jarvis Forge 10.0</div>
                </div>
                <div className="fmf-focus-tabs">
                  {[
                    { id: "all", label: "Wszystkie" },
                    { id: "free", label: "0.00 PLN Free" },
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
                        <strong style={{ fontSize: 13, color: "#f8fafc" }}>{item.shortLabel}</strong>
                        <span className={`fmf-badge ${item.zeroCostStrict ? "is-ok" : "is-warn"}`}>{item.costBadge}</span>
                      </div>
                      <div className="fmf-account-sub" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <span>{item.speedLabelPl}</span>
                        <span>·</span>
                        <span>{item.providerLabel}</span>
                      </div>
                      <div className="fmf-model-desc">
                        <span className="fmf-model-tag-ok">Do czego najlepszy:</span> {item.bestForPl}
                      </div>
                      <div className="fmf-model-desc">
                        <span className="fmf-model-tag-warn">Kiedy unikać:</span> {item.avoidWhenPl}
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 4 }}>
                        <span className="fmf-proto-tag">{item.engine}</span>
                        <button
                          type="button"
                          className="fmf-btn"
                          style={{ minHeight: 30, padding: "4px 10px", fontSize: 11.5 }}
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

          {/* Siatka 9 Silników Kodowania */}
          {(focusSection === "all" || focusSection === "foundry") && (
            <section className="fmf-section-card" aria-label="Silniki kodowania" data-testid="forge-engines-grid">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">KROK 1 · WYBIERZ SILNIK KODOWANIA</div>
                  <div className="fmf-section-title">9 zintegrowanych trybów (darmowe, Ultra i CLI)</div>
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
                      ? `DO 3 SILNIKÓW`
                      : liveInfo
                        ? liveInfo.statusLabel
                        : card.cost;
                  const badgeCls = card.id === "forge_free_mesh" || card.id === "arena" || liveInfo?.status === "ready"
                    ? "fmf-badge is-ok"
                    : liveInfo?.status === "needs_login"
                      ? "fmf-badge is-warn"
                      : "fmf-badge is-cyan";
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
          )}

          {/* Pasek zlecenia nowej misji + Szablony Darmowego Tworzenia */}
          {(focusSection === "all" || focusSection === "foundry") && (
            <div className="ots-surface-card">
              <div className="ots-zone-head" style={{ marginBottom: 8 }}>
                <label htmlFor="forge-goal-input" className="ots-zone-kicker">
                  KROK 2 · OPISZ ZADANIE ({ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name || selectedEngine})
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  {(selectedEngine === "antigravity" || selectedEngine === "claude_ultra") && (
                    <select
                      aria-label="Wybierz model Google AI Ultra"
                      value={agyModel}
                      onChange={(e) => setAgyModel(e.target.value)}
                      style={{ height: 30, fontSize: 12, padding: "0 8px", borderRadius: 7 }}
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
                      style={{ height: 30, fontSize: 12, padding: "0 8px", borderRadius: 7 }}
                    >
                      <option value="read_only">Tylko odczyt / Analiza</option>
                      <option value="plan">Plan architektury</option>
                      <option value="write">Edycja kodu (bezpieczne worktree)</option>
                      {selectedEngine === "codex" && <option value="review">Codex Code Review</option>}
                    </select>
                  )}
                  <span className="ots-pill is-emerald ots-tabular">0.00 PLN DEFAULT</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <textarea
                  id="forge-goal-input"
                  className="ta forge-goal-ta"
                  style={{ flex: "1 1 340px", minHeight: 54 }}
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="Co mam zbudować, naprawić, przejrzeć lub porównać w repozytorium?"
                  disabled={launching || harnessRunning}
                />
                <button
                  type="button"
                  className="btn primary"
                  style={{ width: "auto", marginTop: 0, minHeight: 46, padding: "10px 18px" }}
                  disabled={
                    !connected ||
                    launching ||
                    harnessRunning ||
                    (!goal.trim() && !(selectedEngine === "codex" && engineMode === "review"))
                  }
                  onClick={() => void handleLaunch()}
                >
                  <Play size={14} />{" "}
                  {launching || harnessRunning
                    ? "Pracuję…"
                    : autoRouterEnabled
                      ? `Uruchom (Auto: ${liveRoute.recommended.shortLabel})`
                      : selectedEngine === "forge_free_mesh"
                        ? "Uruchom Autopilot"
                        : selectedEngine === "arena"
                          ? "Uruchom Arenę"
                          : `Uruchom ${ENGINE_CARDS.find((c) => c.id === selectedEngine)?.name.split(" ")[0] || "Silnik"}`}
                </button>
                <button
                  type="button"
                  className="fmf-btn"
                  style={{ minHeight: 46, padding: "10px 14px" }}
                  disabled={!connected || enqueuingBg || !goal.trim()}
                  onClick={() => void handleEnqueueBackground()}
                  data-testid="forge-enqueue-bg-btn"
                  title="Uruchamia zadanie w tle w izolowanym katalogu git worktree z automatycznym przełączaniem silników przy błędzie"
                >
                  {enqueuingBg ? "Dodaję…" : "🔄 Wyślij do pracy w tle (Worktree)"}
                </button>
              </div>
              <div className="fmf-presets-row" style={{ marginTop: 10 }}>
                {FREE_CREATION_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="fmf-preset-chip"
                    onClick={() => {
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
                <div className="chips" style={{ flexWrap: "wrap", marginTop: 6 }}>
                  {EXAMPLES.map((ex) => (
                    <button key={ex} type="button" className="chip" onClick={() => setGoal(ex)}>
                      {ex}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Terminal Wyników Kuźni Matrix / Arena */}
          {harnessResult && (focusSection === "all" || focusSection === "foundry") && (
            <section className="fmf-terminal-card" aria-label="Wynik silnika CLI" data-testid="forge-harness-output">
              <div className="fmf-section-head">
                <div>
                  <div className="fmf-section-kicker">TERMINAL KUŹNI MATRIX</div>
                  <div className="fmf-section-title">
                    {harnessResult.resolvedEngine || harnessResult.harnessId}
                    {typeof harnessResult.durationMs === "number" ? ` · ${Math.round(harnessResult.durationMs / 100) / 10}s` : ""}
                  </div>
                </div>
                <span className={`fmf-badge ${harnessResult.ok ? "is-ok" : "is-danger"}`}>
                  {harnessResult.ok ? "SUKCES" : `BŁĄD (${harnessResult.exitCode ?? -1})`}
                </span>
              </div>
              {Array.isArray(harnessResult.results) && harnessResult.results.length > 0 ? (
                <div className="fmf-arena-grid">
                  {harnessResult.results.map((entry) => (
                    <div key={entry.harnessId} className="fmf-arena-col">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                        <strong>{entry.resolvedEngine}</strong>
                        <span className={`fmf-badge ${entry.ok ? "is-ok" : "is-danger"}`}>
                          {entry.ok ? `${Math.round(entry.durationMs / 100) / 10}s` : "BŁĄD"}
                        </span>
                      </div>
                      <pre className="fmf-terminal-pre" style={{ maxHeight: 240 }}>
                        {entry.stdout || entry.stderr || "(brak wyjścia)"}
                      </pre>
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="fmf-terminal-pre">
                  {harnessResult.stdout || harnessResult.stderr || harnessResult.error || "(brak wyjścia)"}
                </pre>
              )}
              {harnessResult.gitStatus && (
                <div className="fmf-account-sub">
                  Zmienione pliki Git: <code>{harnessResult.gitStatus}</code> (diff wklejono do Strefy B).
                </div>
              )}
            </section>
          )}

          {/* Panel Demona Pracy w Tle (Izolowane Git Worktree) */}
          {(focusSection === "all" || focusSection === "foundry") && (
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
                <div className="fmf-account-sub">
                  Brak zadań w tle. Kliknij <strong>„Wyślij do pracy w tle (Worktree)”</strong> — darmowe modele popracują w bezpiecznej kopii repozytorium ze Stałymi Promptami Ochronnymi i automatycznym przełączaniem przy błędach.
                </div>
              ) : (
                <div className="fmf-daemon-list">
                  {daemonJobs.slice(0, 6).map((job) => {
                    const bCls = job.status === "READY_TO_APPLY" || job.status === "APPLIED"
                      ? "fmf-badge is-ok"
                      : job.status === "QUARANTINED_SAFE" || job.status === "FAILED"
                        ? "fmf-badge is-danger"
                        : "fmf-badge is-warn";
                    return (
                      <div key={job.id} className="fmf-daemon-card">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13 }}>{job.goal}</strong>
                          <span className={bCls}>{DAEMON_STATUS_PL[job.status] || job.status}</span>
                        </div>
                        <div className="fmf-account-sub">
                          Silnik: <code>{job.activeEngine || job.requestedEngine}</code>
                          {job.failoverUsed ? " · ⇄ użyto auto-failover" : ""}
                          {job.changedFiles.length > 0 ? ` · plików: ${job.changedFiles.length}` : ""}
                        </div>
                        {job.error && (
                          <div style={{ fontSize: 12, color: "#fca5a5" }}>⚠ {job.error}</div>
                        )}
                        {job.events.length > 0 && (
                          <pre className="fmf-event-log">
                            {job.events.slice(-4).map((ev) => `${ev.at.slice(11, 19)} [${ev.kind}] ${ev.summary}`).join("\n")}
                          </pre>
                        )}
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {job.diff && (
                            <button
                              type="button"
                              className="fmf-btn"
                              style={{ minHeight: 30, padding: "4px 10px", fontSize: 11.5 }}
                              onClick={() => setDiffOverride({ label: `Worktree ${job.id}`, content: job.diff, patchMode: "READY_TO_APPLY" })}
                            >
                              Podgląd Diff
                            </button>
                          )}
                          {job.status === "READY_TO_APPLY" && (
                            <button
                              type="button"
                              className="fmf-btn fmf-btn-primary"
                              style={{ minHeight: 30, padding: "4px 10px", fontSize: 11.5 }}
                              onClick={() => void handleDaemonApply(job.id)}
                            >
                              ✅ Zastosuj do repozytorium
                            </button>
                          )}
                          {(job.status === "READY_TO_APPLY" || job.status === "QUARANTINED_SAFE") && (
                            <button
                              type="button"
                              className="fmf-btn"
                              style={{ minHeight: 30, padding: "4px 10px", fontSize: 11.5 }}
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
          )}

          {notice && <p className="notice" role="status">ℹ {notice}</p>}

          {activeRun && (
            <div className="ots-surface-card" style={{ display: "grid", gap: 8 }}>
              {needsUserDecision && activeRun.pendingDecision && (
                <div className="forge-card forge-decision-card" role="alert" data-testid="autopilot-decision-card">
                  <div className="forge-row-between">
                    <div className="forge-kicker" style={{ color: "#f59e0b" }}>⚠ WYMAGANA DECYZJA UŻYTKOWNIKA</div>
                    <span className="forge-badge forge-status-waiting_approval">{activeRun.pendingDecision.kind}</span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>{activeRun.pendingDecision.title}</div>
                  <div style={{ fontSize: 12.5, lineHeight: 1.5, marginTop: 4 }}>{activeRun.pendingDecision.reason}</div>
                  <div className="forge-actions-row">
                    {activeRun.status === "waiting_approval" && activeRun.pendingDecision.kind !== "budget_escalation" && (
                      <button type="button" className="btn primary" style={{ width: "auto", marginTop: 0 }} disabled={deciding} onClick={() => void handleDecision("approve")}>
                        {deciding ? "⏳ Przetwarzam…" : "✅ Zatwierdź i wykonaj"}
                      </button>
                    )}
                    {activeRun.status === "waiting_approval" && (
                      <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} disabled={deciding} onClick={() => void handleDecision("reject")}>
                        🛑 Odrzuć operację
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
                  <span className={`forge-badge forge-status-${activeRun.status}`}>{PHASE_LABEL[activeRun.status] || activeRun.status}</span>
                </div>
              </div>
              <div className="forge-progress-wrap" aria-label="Postęp zadania">
                <div className="forge-progress-bar" style={{ width: `${Math.max(4, activeRun.progressPct)}%` }} />
              </div>

              {activeRun.finalResult && (
                <div className={`forge-subcard ${activeRun.status === "completed" ? "forge-ok" : "forge-warn"}`} data-testid="autopilot-verdict-card">
                  <div className="forge-row-between">
                    <span className="ots-zone-kicker">WYNIK KOŃCOWY</span>
                    {verdictLabel && <span className={`forge-badge forge-status-${activeRun.status}`}>{verdictLabel}</span>}
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 4 }}>{activeRun.finalResult}</div>
                  {attemptsList.length > 0 && (
                    <div style={{ marginTop: 6 }}>
                      <button type="button" className="chip" onClick={() => setShowAttempts((v) => !v)}>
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

          {/* STREFA A — Interaktywna Drabina Dowodowa (Evidence Ladder Strip) */}
          {(focusSection === "all" || focusSection === "inspector") && (
          <section className="ots-surface-card" aria-label="Drabina Dowodowa" data-testid="ots-zone-a-ladder">
            <div className="ots-zone-head">
              <div>
                <div className="ots-zone-kicker">STREFA A · INTERAKTYWNA DRABINA DOWODOWA</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {activeTraceBundle
                    ? <>Ślad <code className="ots-tabular">{activeTraceBundle.traceId}</code></>
                    : "Wybierz ślad Flight Recordera (`routing.jsonl` + `execution.jsonl`)"}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {traces.length > 0 && (
                  <select
                    aria-label="Wybierz traceId"
                    value={selectedTraceId}
                    onChange={(e) => setSelectedTraceId(e.target.value)}
                    className="ots-tabular"
                    style={{ height: 28, fontSize: 11.5, background: "#090B0F", color: "#e6edf7", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 6, padding: "0 6px" }}
                  >
                    {traces.map((tr) => (
                      <option key={tr.traceId} value={tr.traceId}>
                        {tr.traceId}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className={`ots-ribbon-btn${errorsOnlyFilter ? " is-active" : ""}`}
                  onClick={() => setErrorsOnlyFilter((v) => !v)}
                  data-testid="ots-trace-errors-filter"
                >
                  <Filter size={12} aria-hidden="true" />
                  <span>Tylko błędy</span>
                </button>
              </div>
            </div>

            <div className="ots-ladder-strip">
              {LADDER_STAGES.map((stage, idx) => {
                const isSelected = selectedLadderId === stage.id;
                const statusClass = !activeTraceBundle
                  ? ""
                  : hasExecutionFailure && stage.id === "werdykt"
                    ? "is-fail"
                    : activeTraceBundle.execution.length > 0 || activeTraceBundle.routing.length > 0
                      ? "is-pass"
                      : "is-warn";
                return (
                  <button
                    key={stage.id}
                    type="button"
                    className={`ots-ladder-node ${statusClass}${isSelected ? " is-selected" : ""}`}
                    onClick={() => setSelectedLadderId(stage.id)}
                    data-testid={`ots-ladder-node-${stage.id}`}
                  >
                    <span className="ots-tabular" style={{ fontSize: 10, color: "#8b9bb4" }}>
                      0{idx + 1}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700 }}>{stage.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="ots-trace-inspector" data-testid="ots-trace-inspector">
              {!activeTraceBundle ? (
                <div className="muted" style={{ fontSize: 11.5 }}>
                  Kliknięcie ogniwa pokaże skorelowane wpisy <code>routing.jsonl</code> i <code>execution.jsonl</code> po wspólnym <code>traceId</code>.
                </div>
              ) : (
                <>
                  {activeTraceBundle.routing.map((r, i) => (
                    <div key={`r-${r.traceId}-${i}`} className="ots-bento-item" style={{ padding: "6px 8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 11.5 }}>
                        <span className="ots-tabular">
                          <strong style={{ color: "#67e8f9" }}>[ROUTING]</strong> {r.provider}/{r.model} · {r.privacyTier}
                        </span>
                        <span className="ots-tabular muted">
                          limit: {r.limitState} · TTFT {r.ttftMs} ms
                          {r.switchReason ? ` · powód: ${r.switchReason}` : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                  {filteredExecutionEntries.length === 0 ? (
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      Brak wpisów <code>execution.jsonl</code> pasujących do wybranego filtra.
                    </div>
                  ) : (
                    filteredExecutionEntries.map((ex, i) => (
                      <div key={`x-${ex.traceId}-${i}`} className="ots-bento-item" style={{ padding: "6px 8px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", fontSize: 11.5 }}>
                          <span className="ots-tabular">
                            <strong style={{ color: ex.exitCode === 0 ? "#6ee7b7" : "#fca5a5" }}>[EXECUTION:{ex.step}]</strong>{" "}
                            exitCode={ex.exitCode} · {ex.durationMs} ms
                          </span>
                          {ex.verificationArtifact && (
                            <span className="ots-pill is-cyan ots-tabular">{ex.verificationArtifact}</span>
                          )}
                        </div>
                        {ex.stderr && (
                          <pre className="ots-diff-viewer" style={{ maxHeight: 90, color: "#fca5a5" }}>
                            {ex.stderr}
                          </pre>
                        )}
                      </div>
                    ))
                  )}
                </>
              )}
            </div>
          </section>
          )}

          {/* STREFA B + STREFA C w układzie Split Cockpit */}
          {(focusSection === "all" || focusSection === "inspector" || focusSection === "evolution") && (
          <div className="ots-zones-split">
            {/* STREFA B — Inspektor Live-Patch & Diff Viewer */}
            {(focusSection === "all" || focusSection === "inspector") && (
            <section className="ots-surface-card" aria-label="Inspektor Live-Patch i Diff Viewer" data-testid="ots-zone-b-diff">
              <div className="ots-zone-head">
                <div>
                  <div className="ots-zone-kicker">STREFA B · INSPEKTOR LIVE-PATCH & DIFF VIEWER</div>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                    {diffOverride?.label || selectedFile?.path || (activeTraceBundle ? `Ślad ${activeTraceBundle.traceId}` : "Brak wybranej łatki")}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span className="ots-pill is-emerald ots-tabular" data-testid="ots-diff-line-counter">
                    +{diffStats.added} / -{diffStats.removed} linii
                  </span>
                  <span className="ots-pill is-amber ots-tabular" title="Status Boot Watchdoga dla tej łatki">
                    Watchdog: {watchdogClassification}
                  </span>
                </div>
              </div>

              <DiffSyntaxView content={displayedDiffText} />

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button
                  type="button"
                  className="ots-ribbon-btn is-active"
                  disabled={!diffOverride?.worktreePath || !diffOverride.files?.length || applyingPatch}
                  onClick={() => void handleApplyLivePatch()}
                  data-testid="ots-apply-hot-swap-btn"
                >
                  <Sparkles size={12} aria-hidden="true" />
                  <span>{applyingPatch ? "Aplikowanie…" : "Zastosuj na żywo (Hot-Swap)"}</span>
                </button>
                <button
                  type="button"
                  className="ots-ribbon-btn"
                  disabled={!diffOverride && (!activeRun || activeBusy || activeRun.modifiedFiles.length === 0 || Boolean(activeRun.rolledBackAt))}
                  onClick={() => void handleRollback()}
                  data-testid="ots-rollback-patch-btn"
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>Cofnij zmianę</span>
                </button>
              </div>
            </section>
            )}

            {/* STREFA C — Centrum Ewolucji (Karty Bento) */}
            {(focusSection === "all" || focusSection === "evolution") && (
            <section className="ots-surface-card" aria-label="Centrum Ewolucji" data-testid="ots-zone-c-evolution">
              <div className="ots-zone-head">
                <div>
                  <div className="ots-zone-kicker">STREFA C · CENTRUM EWOLUCJI (0.00 PLN)</div>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>Backlog /fix · Shadow Mode 5/5 · Opportunity Engine</div>
                </div>
              </div>

              <div className="ots-bento-tabs" role="tablist" aria-label="Karty Centrum Ewolucji">
                <button
                  type="button"
                  role="tab"
                  aria-selected={evolutionTab === "backlog"}
                  className={`ots-bento-tab ots-tabular${evolutionTab === "backlog" ? " is-active" : ""}`}
                  onClick={() => setEvolutionTab("backlog")}
                  data-testid="ots-tab-backlog"
                >
                  <Wrench size={13} aria-hidden="true" />
                  <span>Do poprawy ({backlogItems.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={evolutionTab === "shadow"}
                  className={`ots-bento-tab ots-tabular${evolutionTab === "shadow" ? " is-active" : ""}`}
                  onClick={() => setEvolutionTab("shadow")}
                  data-testid="ots-tab-shadow"
                >
                  <ShieldAlert size={13} aria-hidden="true" />
                  <span>Uczenie & Shadow Mode ({shadowCards.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={evolutionTab === "opportunity"}
                  className={`ots-bento-tab ots-tabular${evolutionTab === "opportunity" ? " is-active" : ""}`}
                  onClick={() => setEvolutionTab("opportunity")}
                  data-testid="ots-tab-opportunity"
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>Opportunity Deck ({opportunities.length})</span>
                </button>
              </div>

              {/* ZAKŁADKA 1: Do poprawy (Backlog) */}
              {evolutionTab === "backlog" && (
                <div className="ots-bento-grid" data-testid="ots-backlog-panel">
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <input
                      type="text"
                      value={fixInput}
                      onChange={(e) => setFixInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleCaptureFixSubmit();
                        }
                      }}
                      placeholder="/fix Opisz usterkę do poprawy (0 tokenów, snapshot RAM)…"
                      aria-label="Szybki wpis /fix do poprawy"
                      style={{
                        flex: "1 1 220px",
                        height: 32,
                        padding: "0 10px",
                        borderRadius: 7,
                        border: "1px solid rgba(255,255,255,0.14)",
                        background: "#090B0F",
                        color: "#e6edf7",
                        fontSize: 12,
                      }}
                      data-testid="ots-fix-input"
                    />
                    <button
                      type="button"
                      className="ots-ribbon-btn is-active"
                      disabled={!fixInput.trim()}
                      onClick={() => void handleCaptureFixSubmit()}
                      data-testid="ots-fix-submit-btn"
                    >
                      Zapisz do poprawy
                    </button>
                  </div>

                  {backlogItems.length === 0 ? (
                    <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                      Brak pozycji do poprawy. Wpisz <code>/fix …</code> lub użyj palety <code>Ctrl+K</code>.
                    </p>
                  ) : (
                    backlogItems.slice(0, 8).map((item) => {
                      const snapOpen = expandedSnapId === item.id;
                      const errCount = Array.isArray(item.snapshot?.recentErrors) ? item.snapshot.recentErrors.length : 0;
                      return (
                        <div key={`fix-${item.id}`} className="ots-bento-item" data-testid={`ots-backlog-item-${item.id}`}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
                            <strong style={{ fontSize: 12.5 }}>{item.title}</strong>
                            <span className={`ots-pill ots-tabular ${item.status === "VERIFIED" ? "is-emerald" : "is-amber"}`}>
                              {item.status}
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <button
                              type="button"
                              className="chip ots-tabular"
                              onClick={() => setExpandedSnapId(snapOpen ? null : item.id)}
                            >
                              contextSnapshot · widok: {item.snapshot?.activeView || "forge"} · błędów: {errCount}
                            </button>
                          </div>
                          {snapOpen && (
                            <div className="ots-tabular muted" style={{ fontSize: 11, background: "#10141C", padding: 6, borderRadius: 6 }}>
                              <div>Branch: {item.snapshot?.gitBranch || "—"} · Commit: {item.snapshot?.commitSha || "HEAD"}</div>
                              {errCount > 0 && item.snapshot.recentErrors?.map((errLine, ei) => (
                                <div key={`se-${ei}`} style={{ color: "#fca5a5" }}>• {errLine}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* ZAKŁADKA 2: Uczenie & Shadow Mode (5/5) */}
              {evolutionTab === "shadow" && (
                <div className="ots-bento-grid" data-testid="ots-shadow-panel">
                  {shadowCards.length === 0 ? (
                    <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                      Brak aktywnych kart kwarantanny Shadow Mode. Krystalizuj wykryte luki poniżej.
                    </p>
                  ) : (
                    shadowCards.map((card) => {
                      const threshold = card.threshold || 5;
                      const isPromoted = card.status === "INSTANT_REFLEX";
                      const dots = [0, 1, 2, 3, 4];
                      return (
                        <div key={card.id} className="ots-bento-item" data-testid={`ots-shadow-card-${card.id}`}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 12.5 }}>{card.title}</strong>
                            <span className={`ots-pill ots-tabular ${isPromoted ? "is-emerald" : card.rejections > 0 ? "is-crimson" : "is-amber"}`}>
                              {card.status}
                            </span>
                          </div>
                          {card.description && (
                            <div className="muted" style={{ fontSize: 11.5 }}>{card.description}</div>
                          )}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <div className="ots-shadow-dots ots-tabular" data-testid={`ots-shadow-progress-${card.id}`}>
                              {dots.map((d) => (
                                <span
                                  key={`dot-${d}`}
                                  className={`ots-dot${d < card.approvals ? (isPromoted ? " is-promoted" : " is-filled") : ""}`}
                                />
                              ))}
                              <span>{card.approvals}/{threshold} do Instant Reflex</span>
                            </div>
                            <div style={{ display: "flex", gap: 6 }}>
                              <button
                                type="button"
                                className="ots-ribbon-btn is-active"
                                disabled={isPromoted}
                                onClick={() => void handleShadowFeedback(card.id, true)}
                                data-testid={`ots-shadow-approve-${card.id}`}
                              >
                                <CheckCircle2 size={12} aria-hidden="true" />
                                <span>Zatwierdź</span>
                              </button>
                              <button
                                type="button"
                                className="ots-ribbon-btn"
                                onClick={() => void handleShadowFeedback(card.id, false)}
                                data-testid={`ots-shadow-reject-${card.id}`}
                              >
                                <XCircle size={12} aria-hidden="true" />
                                <span>Odrzuć</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {gapsList.length > 0 && (
                    <div style={{ marginTop: 4 }}>
                      <div className="ots-zone-kicker" style={{ marginBottom: 4 }}>
                        Wykryte Luki Kompetencyjne ({gapsList.length})
                      </div>
                      <div className="ots-bento-grid">
                        {gapsList.slice(0, 4).map((g) => (
                          <div key={g.gapKey} className="ots-bento-item" style={{ padding: "6px 8px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
                              <span style={{ fontSize: 12 }}>
                                <strong className="ots-tabular">[{g.detector}]</strong> {g.summary}
                              </span>
                              {g.status === "OPEN" && (
                                <button
                                  type="button"
                                  className="chip"
                                  onClick={() => void handleCrystallizeGap(g)}
                                >
                                  Krystalizuj → Shadow
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {genomeRules.length > 0 && (
                    <div className="ots-surface-work" style={{ fontSize: 11.5 }}>
                      <div className="ots-zone-kicker" style={{ marginBottom: 4 }}>
                        OwnerExpectationGenome ({genomeRules.length} aktywnych reguł)
                      </div>
                      {genomeRules.slice(0, 4).map((rule) => (
                        <div key={rule.key} className="muted ots-tabular">
                          • ({Math.round(rule.confidence * 100)}%) {rule.ruleText}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ZAKŁADKA 3: Opportunity Deck */}
              {evolutionTab === "opportunity" && (
                <div className="ots-bento-grid" data-testid="ots-opportunity-panel">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span className="muted ots-tabular" style={{ fontSize: 11.5 }}>
                      Odrzucono przez Jarvis Critic (brak dowodów/testu): {rejectedByCriticCount}
                    </span>
                    <button
                      type="button"
                      className="ots-ribbon-btn is-active"
                      disabled={scanningOpps}
                      onClick={() => void handleScanOpportunities()}
                      data-testid="ots-scan-opportunities-btn"
                    >
                      <RefreshCw size={12} aria-hidden="true" />
                      <span>{scanningOpps ? "Skanuję…" : "Skanuj okazje (0 tokenów)"}</span>
                    </button>
                  </div>

                  {opportunities.length === 0 ? (
                    <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                      Brak zaakceptowanych okazji w tym skanie. Kliknij „Skanuj okazje”, aby przeszukać repozytorium i ślady JSONL.
                    </p>
                  ) : (
                    opportunities.map((opp) => {
                      const pct = Math.max(5, Math.min(100, Math.round((opp.confidence || 0.75) * 100)));
                      return (
                        <div key={opp.id} className="ots-bento-item" data-testid={`ots-opportunity-card-${opp.id}`}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 12.5 }}>{opp.title}</strong>
                            <span className="ots-pill is-emerald ots-tabular">{opp.estimatedGain}</span>
                          </div>
                          <div className="muted" style={{ fontSize: 11.5 }}>{opp.summary}</div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <span className="ots-pill ots-tabular">{opp.sourceFile}</span>
                            <span className="ots-pill is-amber ots-tabular">ryzyko: {opp.riskLevel}</span>
                            {opp.worktreeProof?.verified && (
                              <span className="ots-pill is-emerald ots-tabular">Worktree Build: PASS</span>
                            )}
                          </div>
                          <div className="ots-conf-bar" title={`Pewność Critic: ${pct}%`}>
                            <div className="ots-conf-fill" style={{ transform: `scaleX(${pct / 100})` }} />
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <span className="muted ots-tabular" style={{ fontSize: 11 }}>Pewność: {pct}% · Test: {opp.testMethod}</span>
                            <button
                              type="button"
                              className="ots-ribbon-btn"
                              onClick={() => {
                                setDiffOverride({
                                  label: `${opp.sourceFile} — ${opp.title}`,
                                  content: formatOpportunityPreviewDiff(opp),
                                  worktreePath: opp.worktreeProof?.worktreePath,
                                  patchMode: "HOT_SWAP_READY",
                                });
                              }}
                              data-testid={`ots-opp-preview-${opp.id}`}
                            >
                              Podgląd łatki w Inspektorze
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </section>
            )}
          </div>
          )}
        </div>
      </WorkspaceLayout>
  );

  if (standalone) {
    return (
      <div
        className={`forge-panel is-standalone-ide${matrixTheme ? " is-matrix-foundry" : ""}`}
        aria-label="Jarvis Forge 9.0 — osobne okno IDE"
      >
        {workspaceBody}
      </div>
    );
  }

  return (
    <Modal
      ariaLabel="Jarvis Autopilot — autonomiczny wykonawca zadań programistycznych"
      className={`panel-xl ows-hosted forge-panel${matrixTheme ? " is-matrix-foundry" : ""}`}
      dirty={Boolean(goal.trim() || fixInput.trim())}
      onClose={onClose}
    >
      {workspaceBody}
    </Modal>
  );
}
