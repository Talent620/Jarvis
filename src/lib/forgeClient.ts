// === Klient JARVIS FORGE (łącznik UI React <-> lokalny serwer Forge :3220) ===
// Zero konfiguracji dla użytkownika: automatycznie korzysta z lokalnego serwera
// (w Electronie uruchamia go przez IPC `ensureLocalForge`) oraz pobiera już wpisane
// klucze darmowych dostawców i adres Ollamy z `store.settings` (wyłącznie w RAM). S9-safe.

import { desktop } from "./desktop";
import { fetchTimeout } from "./http";
import { privateJarvisEndpoint } from "./cloudDesktopOrigin";
import { isMainVaultHandle, orderedKeys, ZERO_KEY_SENTINEL } from "./keys";
import { store } from "./store";

export const FORGE_DEFAULT_URL = privateJarvisEndpoint("/api/forge") || "http://127.0.0.1:3220";

export type ForgeCostPolicy = "zero_cost" | "local_only" | "allow_promo_credits" | "allow_credits" | "allow_paid";

export interface ForgeHardwareProfile {
  platform: string;
  arch: string;
  cpuCores: number;
  totalRamGb: number;
  freeRamGb: number;
  gpu: { name: string; vramGb: number } | null;
  tier: string;
  recommendedOllamaModels: string[];
  localStrategy: string;
}

export interface ForgeProviderStatus {
  id: string;
  label: string;
  costTier: "local" | "free_api" | "promo_credit" | "paid";
  protocol: string;
  status: "ready" | "offline" | "untested" | "not_configured" | "auth_error" | "billing_quarantine" | "blocked_by_policy" | "blocked_by_privacy" | "retired" | "cooldown";
  statusReason: string;
  allowedInPolicy: boolean;
  defaultModel: string;
  contextChars: number;
  limitsNote: string;
  privacyNote: string;
  learnedScore: number | null;
  keyPoolSize?: number;
  deprecated?: boolean;
  rateLimit?: {
    remainingRequests?: string | null;
    limitRequests?: string | null;
    remainingTokens?: string | null;
    resetRequests?: string | null;
    updatedAt?: string;
  } | null;
  cloudflareNeurons?: { dayUtc: string; used: number; limit: number; softCap: number };
  installedModels?: string[];
}

export type RepoPrivacyPolicy = "eea_safe_free" | "public_sandbox" | "private_client_repo";

export type ForgeHarnessId =
  | "forge_free_mesh"
  | "antigravity"
  | "claude_ultra"
  | "codex"
  | "gemini_cli"
  | "opencode"
  | "qwen_code"
  | "claude_code"
  | "arena";

export type ForgeHarnessMode = "write" | "read_only" | "plan" | "review";

export interface ForgeUltraModelOption {
  id: string;
  label: string;
}

export interface ForgeCliHarnessInfo {
  id: string;
  label: string;
  shortLabel: string;
  binaryFound: boolean;
  binaryPath: string | null;
  version: string | null;
  status: "ready" | "needs_login" | "missing";
  statusLabel: string;
  authSource: string;
  costLabel: string;
  protocol?: string;
  acpSupported?: boolean;
  modes: string[];
  canLoginInteractive: boolean;
  loginHint: string;
}

export interface ForgeAccountInfo {
  id: string;
  label: string;
  connected: boolean;
  status: "connected" | "needs_login" | "missing" | "billing_quarantine";
  accountLabel: string;
  costBadge: string;
  detail: string;
  canLoginInteractive: boolean;
  loginHarnessId?: string;
}

export interface ForgeHarnessStatusResponse {
  ok: boolean;
  harnesses: ForgeCliHarnessInfo[];
  accounts: ForgeAccountInfo[];
  ultraModels?: ForgeUltraModelOption[];
  summary: {
    harnessesReady: number;
    harnessesTotal: number;
    accountsConnected: number;
    accountsTotal: number;
  };
}

export interface ForgeStreamEvent {
  at: string;
  kind: "thinking" | "tool" | "text" | "status" | "error";
  summary: string;
}

export interface ForgeGuardrailRule {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  promptLine: string;
}

export interface ForgeGuardrailConfig {
  rules: ForgeGuardrailRule[];
  customPromptText: string;
  repoPrivacyPolicy: RepoPrivacyPolicy;
  privacyAllowlist: string[];
  updatedAt: string | null;
}

export interface ForgeDaemonJob {
  id: string;
  goal: string;
  repoRoot: string;
  requestedEngine: string;
  activeEngine: string | null;
  agyModel?: string | null;
  routedReason?: string;
  attempts: Array<{ engine: string; ok: boolean; exitCode: number; durationMs: number; error: string | null }>;
  failoverUsed: boolean;
  status: "QUEUED" | "RUNNING" | "READY_TO_APPLY" | "NO_CHANGES" | "QUARANTINED_SAFE" | "APPLIED" | "DISCARDED" | "FAILED";
  worktreeId: string | null;
  changedFiles: Array<{ path: string; action: string; status: string }>;
  diff: string;
  safetyReport: { ok: boolean; violations: Array<{ file: string; rule: string; detail: string }> } | null;
  outputSummary: string;
  error: string | null;
  events: ForgeStreamEvent[];
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface ForgeArenaEntry {
  harnessId: string;
  resolvedEngine: string;
  ok: boolean;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

export interface ForgeHarnessRunResponse {
  ok: boolean;
  harnessId: string;
  resolvedEngine?: string;
  mode?: string;
  exitCode?: number;
  durationMs?: number;
  stdout?: string;
  stderr?: string;
  timedOut?: boolean;
  gitStatus?: string;
  gitDiff?: string;
  error?: string;
  events?: ForgeStreamEvent[];
  worktreeMerged?: boolean;
  safetyReport?: { ok: boolean; violations: Array<{ file: string; rule: string; detail: string }> };
  results?: ForgeArenaEntry[];
}

export interface ForgePlanStep {
  id: string;
  title: string;
  role: string;
  status: "pending" | "active" | "done" | "failed";
  note?: string;
}

export interface ForgeActionLog {
  at: string;
  role: string;
  type: string;
  text: string;
  ok: boolean;
}

export interface ForgeTestResult {
  command: string;
  ok: boolean;
  code: number;
  durationMs: number;
  output: string;
  errorSignature?: string | null;
  at: string;
}

export interface ForgeModifiedFile {
  path: string;
  action: "created" | "modified" | "deleted";
  diff: string;
  bytes: number;
  syntaxOk: boolean;
  syntaxError?: string;
  updatedAt: string;
}

export interface ForgeProblem {
  at: string;
  severity: "warn" | "error" | "blocker";
  message: string;
  errorSignature?: string;
  strategyPivot?: string | null;
}

export interface ForgeReview {
  approved: boolean;
  reviewer: string;
  independentModelReviewed?: boolean;
  summary: string;
  issues: string[];
  secretScanClean: boolean;
}

export interface ForgePendingDecision {
  required: boolean;
  kind: "destructive_or_external" | "budget_escalation" | "no_free_provider" | "budget_limit" | "time_limit" | "iteration_limit" | "iteration_or_repair_limit" | string;
  title: string;
  reason: string;
  triggers?: { kind: string; label: string; match: string }[];
  options?: string[];
}

export interface ForgeAttemptRecord {
  attempt: number;
  cycle: number;
  iteration: number;
  strategy: string;
  tier: string;
  provider: string;
  model: string;
  ok: boolean;
  errorSignature: string | null;
  testsPassed: number;
  testsTotal: number;
  modifiedCount: number;
  at: string;
}

export interface ForgeDifficulty {
  level: "simple" | "medium" | "hard";
  score: number;
  targetTier: string;
  reasons: string[];
}

export interface ForgeTeamComposition {
  teamPattern: string;
  agentCount: number;
  roles: { role: string; tier: string; reason: string }[];
  omittedRoles?: string[];
  skipArchitect?: boolean;
  useCompetitive?: boolean;
  competitiveReason?: string;
  initialTier: string;
  escalationLadder: string[];
  rationale: string;
}

export interface ForgeRunState {
  id: string;
  goal: string;
  repoRoot: string;
  worktreePath?: string | null;
  costPolicy: ForgeCostPolicy;
  budgetLocked?: boolean;
  status: "queued" | "scouting" | "planning" | "executing" | "verifying" | "debugging" | "reviewing" | "waiting_approval" | "completed" | "paused" | "blocked" | "failed";
  verdict?: "PASS" | "PAUSED" | "BLOCKED" | "WAITING_APPROVAL" | "FAILED" | null;
  phase: string;
  pauseReason?: string | null;
  pendingDecision?: ForgePendingDecision | null;
  activeRole: string;
  activeExecutor: { provider: string; model: string; costTier: string; reason: string } | null;
  progressPct: number;
  iteration: number;
  maxIterations: number;
  repairCycle: number;
  maxRepairCycles: number;
  maxDurationMs?: number;
  strategy: string;
  strategiesTried: string[];
  attemptHistory?: ForgeAttemptRecord[];
  difficulty?: ForgeDifficulty | null;
  teamComposition?: ForgeTeamComposition | null;
  activeIntelligenceTier?: string | null;
  adaptiveTrace?: { at: string; event: string; fromTier?: string; toTier?: string; tier?: string; rationale?: string }[];
  usageTotals?: { inputTokens: number; outputTokens: number; estimatedPromoUsd?: number };
  impactAnalysis?: { blastRadius: number; riskLevel: string; directImporters: string[]; affectedTests: string[] } | null;
  securityEvents?: { at: string; kind: string; source: string; detail: string }[];
  budgetSnapshot?: {
    experimentSpentUsd: number;
    maxExperimentUsd: number;
    totalSpentUsd: number;
    maxTotalUsd: number;
    outOfPocketUsd?: number;
  } | null;
  autopilot?: {
    zeroConfig?: boolean;
    stages?: { id: string; name: string; role: string; zeroTokens: boolean }[];
    safety?: { safeAuto: boolean; riskLevel: string; triggers: { kind: string; label: string; match: string }[] };
    limits?: { maxIterations: number; maxRepairCycles: number; maxDurationMs: number; costPolicy: string; outOfPocketLimitUsd: number | null; budgetLocked: boolean };
    executionConfig?: { leanSimple: boolean; useWorktree: boolean; useCompetitive: boolean };
    memoryContextSummary?: { lessonsCount: number; failedAttemptsCount: number; decisionsCount: number; adrsCount?: number; projectChecksCount?: number };
  } | null;
  plan: ForgePlanStep[];
  recentActions: ForgeActionLog[];
  testResults: ForgeTestResult[];
  modifiedFiles: ForgeModifiedFile[];
  problems: ForgeProblem[];
  review: ForgeReview | null;
  finalResult: string | null;
  providersUsed: string[];
  resumedCount?: number;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  rolledBackAt?: string;
}

export interface ForgeAutopilotPlan {
  goal: string;
  repoRoot: string;
  status: string;
  canExecute: boolean;
  decisionRequired: boolean;
  pendingDecision: ForgePendingDecision | null;
  safety: { safeAuto: boolean; riskLevel: string; triggers: { kind: string; label: string; match: string }[]; decisionPrompt: string | null };
  difficulty: ForgeDifficulty;
  teamComposition: ForgeTeamComposition;
  stages: { id: string; name: string; role: string; zeroTokens: boolean }[];
  limits: { maxIterations: number; maxRepairCycles: number; maxDurationMs: number; costPolicy: string; outOfPocketLimitUsd: number | null; budgetLocked: boolean };
  resources: { hardwareTier: string; readyCount: number; readyLocalCount: number; readyApiFreeCount: number; readyPromoCount: number; readyProviders: { id: string; label: string; costCategory: string; defaultModel: string }[] };
}

export interface ForgeMemorySnapshot {
  repoRoot: string;
  updatedAt: string;
  architecture: {
    name: string;
    languages: string[];
    totalFiles: number;
    edgeCount: number;
    testCommands: string[];
    projectRules: string[];
  } | null;
  lessons: {
    id: string;
    errorSignature: string;
    errorSummary: string;
    fixSummary: string;
    utilityScore: number;
    verifiedCount: number;
  }[];
  failedAttempts: {
    id: string;
    errorSignature: string;
    strategy: string;
    attemptSummary: string;
    at: string;
  }[];
  decisions: {
    id: string;
    title: string;
    rationale: string;
    testEvidence: string;
    at: string;
  }[];
  modelStats: Record<string, {
    provider: string;
    model: string;
    role: string;
    calls: number;
    successes: number;
    verifiedRuns: number;
    verifiedPasses: number;
    avgLatencyMs: number;
  }>;
  strategyStats: Record<string, { strategy: string; runs: number; successes: number; avgIterations: number }>;
  taskHistory: { runId: string; goal: string; status: string; testsPassed: boolean; finishedAt: string }[];
}

export interface ForgeSession {
  url: string;
  token: string;
  defaultRepoRoot: string;
  version: string;
}

let cachedSession: ForgeSession | null = null;

/**
 * Zbierz aktualne klucze dostawców i adres Ollamy z ustawień Jarvisa (wyłącznie w RAM).
 * ZASADA BEZPIECZEŃSTWA: klucze płatne (`anthropic`) oraz promocyjne (`modal`) NIE są przekazywane
 * w polityce `zero_cost` ani `local_only`.
 */
export function collectJarvisProviderKeys(costPolicy: ForgeCostPolicy = "zero_cost"): Record<string, string> {
  const s = store.settings;
  const out: Record<string, string> = {};
  if (s.ollamaUrl && s.ollamaUrl.trim()) out.ollamaUrl = s.ollamaUrl.trim();
  if (costPolicy === "local_only") return out;

  const freeIds = ["gemini", "cerebras", "groq", "mistral", "openrouter", "nvidia", "github", "cohere"] as const;
  for (const id of freeIds) {
    const candidates = [...orderedKeys(id), (s.keys && s.keys[id]) || ""];
    const cleanList: string[] = [];
    for (const raw of candidates) {
      for (const part of String(raw || "").split(/[\s,;]+/)) {
        const clean = part.trim().replace(/^["']|["']$/g, "");
        if (!clean || isMainVaultHandle(clean) || clean === ZERO_KEY_SENTINEL) continue;
        if (!cleanList.includes(clean)) cleanList.push(clean);
      }
    }
    if (cleanList.length > 0) out[id] = id === "nvidia" ? cleanList.join(",") : cleanList[0];
  }
  const extraKeys = (s.keys || {}) as Record<string, string | undefined>;
  if (extraKeys.sambanova && extraKeys.sambanova.trim() && !isMainVaultHandle(extraKeys.sambanova)) out.sambanova = extraKeys.sambanova.trim();
  if (extraKeys.cloudflare && extraKeys.cloudflare.trim() && !isMainVaultHandle(extraKeys.cloudflare)) out.cloudflare = extraKeys.cloudflare.trim();
  if (extraKeys.cloudflareAccountId && extraKeys.cloudflareAccountId.trim()) out.cloudflareAccountId = extraKeys.cloudflareAccountId.trim();

  if (costPolicy === "allow_promo_credits" || costPolicy === "allow_credits" || costPolicy === "allow_paid") {
    const modalKey = [...orderedKeys("modal"), (s.keys && s.keys.modal) || ""].find((k) => {
      const c = String(k || "").trim();
      return Boolean(c && !isMainVaultHandle(c) && c !== ZERO_KEY_SENTINEL);
    }) || "";
    if (modalKey && modalKey.trim()) out.modal = modalKey.trim();
    if (s.modalUrl && s.modalUrl.trim()) out.modalUrl = s.modalUrl.trim();
  }
  if (costPolicy === "allow_paid") {
    const anthropicKey = [...orderedKeys("anthropic"), (s.keys && s.keys.anthropic) || ""].find((k) => {
      const c = String(k || "").trim();
      return Boolean(c && !isMainVaultHandle(c) && c !== ZERO_KEY_SENTINEL);
    }) || "";
    if (anthropicKey && anthropicKey.trim()) out.anthropic = anthropicKey.trim();
  }
  return out;
}

/** Połącz z lokalnym serwerem JARVIS Forge (w Electronie uruchamia go automatycznie). */
export async function connectForge(baseUrl = FORGE_DEFAULT_URL): Promise<ForgeSession> {
  const cleanUrl = baseUrl.replace(/\/+$/, "");

  const d = desktop();
  if (d && d.ensureLocalForge) {
    const ensured = await d.ensureLocalForge(cleanUrl + "/");
    if (ensured && ensured.ok && ensured.token) {
      const healthRes = await fetchTimeout(`${cleanUrl}/api/health`, {}, 3000);
      const health = await healthRes.json().catch(() => ({}));
      cachedSession = {
        url: ensured.url || cleanUrl,
        token: ensured.token,
        defaultRepoRoot: String(health.defaultRepoRoot || "."),
        version: String(health.version || "1.1.0"),
      };
      return cachedSession;
    }
  }

  const res = await fetchTimeout(`${cleanUrl}/api/session`, {
    headers: { "X-Forge-Client": "jarvis-ui" },
  }, 4000);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.token) {
    throw new Error((data && data.error) || "Lokalny serwer JARVIS Forge nie odpowiada (uruchom: npm run forge:server).");
  }
  cachedSession = {
    url: cleanUrl,
    token: String(data.token),
    defaultRepoRoot: String(data.defaultRepoRoot || "."),
    version: String(data.version || "1.1.0"),
  };
  return cachedSession;
}

async function ensureSession(baseUrl = FORGE_DEFAULT_URL): Promise<ForgeSession> {
  if (cachedSession && cachedSession.url === baseUrl.replace(/\/+$/, "")) return cachedSession;
  return connectForge(baseUrl);
}

export function resetForgeSessionCache(): void {
  cachedSession = null;
}

export async function forgeFetch<T>(pathAndQuery: string, init: RequestInit = {}, baseUrl = FORGE_DEFAULT_URL): Promise<T> {
  let sess = await ensureSession(baseUrl);
  const doCall = async (s: ForgeSession) => {
    const res = await fetchTimeout(`${s.url}${pathAndQuery}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Forge-Token": s.token,
        "X-Forge-Client": "jarvis-ui",
        ...(init.headers || {}),
      },
    }, 15_000);
    const data = await res.json().catch(() => null);
    return { res, data };
  };

  let { res, data } = await doCall(sess);
  if (res.status === 401) {
    cachedSession = null;
    sess = await connectForge(baseUrl);
    ({ res, data } = await doCall(sess));
  }
  if (!res.ok || !data || data.ok === false) {
    throw new Error((data && data.error) || `Błąd serwera JARVIS Forge (HTTP ${res.status}).`);
  }
  return data as T;
}

export async function getForgeProviders(costPolicy: ForgeCostPolicy = "zero_cost", repoPath?: string): Promise<{
  hardware: ForgeHardwareProfile;
  providers: ForgeProviderStatus[];
}> {
  return forgeFetch("/api/providers/status", {
    method: "POST",
    body: JSON.stringify({
      costPolicy,
      repoPath: repoPath || undefined,
      providerKeys: collectJarvisProviderKeys(costPolicy),
      probe: true,
    }),
  });
}

export async function listForgeRuns(repoPath?: string): Promise<{ repoRoot: string; runs: ForgeRunState[] }> {
  const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  return forgeFetch(`/api/runs${q}`);
}

export async function getForgeRun(runId: string, repoPath?: string): Promise<{ run: ForgeRunState }> {
  const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  return forgeFetch(`/api/runs/${encodeURIComponent(runId)}${q}`);
}

export async function planAutopilot(opts: {
  goal: string;
  repoPath?: string;
  costPolicy?: ForgeCostPolicy;
}): Promise<{ plan: ForgeAutopilotPlan }> {
  const policy = opts.costPolicy || "zero_cost";
  return forgeFetch("/api/autopilot/plan", {
    method: "POST",
    body: JSON.stringify({
      goal: opts.goal,
      repoPath: opts.repoPath || undefined,
      costPolicy: policy,
      providerKeys: collectJarvisProviderKeys(policy),
    }),
  });
}

/** Uruchom misję JARVIS Autopilot jednym poleceniem (zero ręcznej konfiguracji modelu/zespołu/strategii). */
export async function startAutopilotRun(opts: {
  goal: string;
  repoPath?: string;
  costPolicy?: ForgeCostPolicy;
  initiatedBy?: "user" | "agent";
  fullAutonomy?: boolean;
  userApprovedPaid?: boolean;
  allowCompetitive?: boolean;
  wait?: boolean;
}): Promise<{
  ok: boolean;
  runId: string | null;
  status: string;
  verdict?: string;
  decisionRequired?: boolean;
  run: ForgeRunState | null;
  missionPlan?: ForgeAutopilotPlan;
}> {
  const policy = opts.costPolicy || "zero_cost";
  let sess = await ensureSession();
  const doCall = async (s: ForgeSession) => {
    const res = await fetchTimeout(`${s.url}/api/autopilot/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forge-Token": s.token,
        "X-Forge-Client": "jarvis-ui",
      },
      body: JSON.stringify({
        goal: opts.goal,
        repoPath: opts.repoPath || undefined,
        costPolicy: policy,
        initiatedBy: opts.initiatedBy || "user",
        fullAutonomy: opts.fullAutonomy === true,
        userApprovedPaid: opts.userApprovedPaid === true,
        allowCompetitive: opts.allowCompetitive === true,
        wait: opts.wait === true,
        providerKeys: collectJarvisProviderKeys(policy),
      }),
    }, 30_000);
    const data = await res.json().catch(() => null);
    return { res, data };
  };
  let { res, data } = await doCall(sess);
  if (res.status === 401) {
    cachedSession = null;
    sess = await connectForge();
    ({ res, data } = await doCall(sess));
  }
  // `waiting_approval` oraz `blocked` (brak darmowego modelu) zwracają HTTP 200 z pełnym rekordem `run` i `decisionRequired: true`
  if (!res.ok || !data) {
    throw new Error((data && data.error) || `Błąd serwera JARVIS Autopilot (HTTP ${res.status}).`);
  }
  if (data.ok === false && !data.run) {
    throw new Error(data.error || "Misja Autopilota odrzucona.");
  }
  return {
    ok: Boolean(data.ok),
    runId: (data.run && data.run.id) || data.runId || null,
    status: String(data.status || (data.run && data.run.status) || "scouting"),
    verdict: data.verdict,
    decisionRequired: Boolean(data.decisionRequired),
    run: (data.run as ForgeRunState) || null,
    missionPlan: data.missionPlan as ForgeAutopilotPlan | undefined,
  };
}

/** Zatwierdź lub odrzuć zadanie Autopilota oczekujące na decyzję użytkownika (`waiting_approval`). */
export async function decideAutopilotRun(opts: {
  runId: string;
  decision: "approve" | "reject";
  repoPath?: string;
  costPolicy?: ForgeCostPolicy;
  wait?: boolean;
}): Promise<{ ok: boolean; runId: string; status?: string; verdict?: string; run?: ForgeRunState }> {
  const policy = opts.costPolicy || "zero_cost";
  const sess = await ensureSession();
  const res = await fetchTimeout(`${sess.url}/api/autopilot/${encodeURIComponent(opts.runId)}/decide`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forge-Token": sess.token,
      "X-Forge-Client": "jarvis-ui",
    },
    body: JSON.stringify({
      decision: opts.decision,
      repoPath: opts.repoPath || undefined,
      wait: opts.wait === true,
      providerKeys: collectJarvisProviderKeys(policy),
    }),
  }, 20_000);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error((data && data.error) || `Błąd decyzji Autopilota (HTTP ${res.status}).`);
  }
  return {
    ok: Boolean(data.ok),
    runId: opts.runId,
    status: data.status,
    verdict: data.verdict,
    run: data.run as ForgeRunState | undefined,
  };
}

export async function startForgeRun(opts: {
  goal: string;
  repoPath?: string;
  costPolicy?: ForgeCostPolicy;
}): Promise<{ runId: string; run: ForgeRunState | null }> {
  const policy = opts.costPolicy || "zero_cost";
  return forgeFetch("/api/runs", {
    method: "POST",
    body: JSON.stringify({
      goal: opts.goal,
      repoPath: opts.repoPath || undefined,
      costPolicy: policy,
      providerKeys: collectJarvisProviderKeys(policy),
    }),
  });
}

export async function pauseForgeRun(runId: string, repoPath?: string): Promise<void> {
  const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  await forgeFetch(`/api/runs/${encodeURIComponent(runId)}/pause${q}`, { method: "POST", body: "{}" });
}

export async function cancelForgeRun(runId: string, repoPath?: string): Promise<void> {
  const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  await forgeFetch(`/api/runs/${encodeURIComponent(runId)}/cancel${q}`, { method: "POST", body: "{}" });
}

export async function resumeForgeRun(
  runId: string,
  repoPath?: string,
  costPolicy: ForgeCostPolicy = "zero_cost",
): Promise<{ ok: boolean; runId: string; resumed?: boolean; status?: string; run?: ForgeRunState }> {
  return forgeFetch(`/api/runs/${encodeURIComponent(runId)}/resume`, {
    method: "POST",
    body: JSON.stringify({ repoPath, costPolicy, providerKeys: collectJarvisProviderKeys(costPolicy) }),
  });
}

export async function rollbackForgeRunClient(runId: string, repoPath?: string): Promise<{ rollback: { restoredCount: number } }> {
  return forgeFetch(`/api/runs/${encodeURIComponent(runId)}/rollback`, {
    method: "POST",
    body: JSON.stringify({ repoPath }),
  });
}

export async function getForgeMemory(repoPath?: string): Promise<{ repoRoot: string; memory: ForgeMemorySnapshot }> {
  const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  return forgeFetch(`/api/memory${q}`);
}

export async function getForgeHarnessesStatus(repoPath?: string): Promise<ForgeHarnessStatusResponse> {
  return forgeFetch("/api/harnesses/status", {
    method: "POST",
    body: JSON.stringify({
      repoPath: repoPath || undefined,
      providerKeys: collectJarvisProviderKeys("zero_cost"),
      probe: false,
    }),
  });
}

export async function runForgeHarness(params: {
  harnessId: string;
  harnessIds?: string[];
  prompt: string;
  repoPath?: string;
  mode?: ForgeHarnessMode;
  effort?: "low" | "medium" | "high";
  agyModel?: string;
  isolateInWorktree?: boolean;
  timeoutMs?: number;
}): Promise<ForgeHarnessRunResponse> {
  return forgeFetch("/api/harnesses/run", {
    method: "POST",
    body: JSON.stringify({
      harnessId: params.harnessId,
      harnessIds: params.harnessIds,
      prompt: params.prompt,
      repoPath: params.repoPath || undefined,
      mode: params.mode || "read_only",
      effort: params.effort || "medium",
      agyModel: params.agyModel || undefined,
      isolateInWorktree: params.isolateInWorktree !== false,
      timeoutMs: params.timeoutMs || 120000,
      providerKeys: collectJarvisProviderKeys("zero_cost"),
    }),
  });
}

export async function getForgeGuardrails(repoPath?: string): Promise<{ ok: boolean; repoRoot: string; config: ForgeGuardrailConfig }> {
  const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  return forgeFetch(`/api/guardrails${q}`);
}

export async function saveForgeGuardrails(payload: {
  repoPath?: string;
  enabledRuleIds?: string[];
  customPromptText?: string;
  repoPrivacyPolicy?: RepoPrivacyPolicy;
  privacyAllowlist?: string[];
}): Promise<{ ok: boolean; repoRoot: string; config: ForgeGuardrailConfig }> {
  return forgeFetch("/api/guardrails", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function listForgeDaemonJobs(): Promise<{ ok: boolean; jobs: ForgeDaemonJob[] }> {
  return forgeFetch("/api/daemon/jobs");
}

export interface ForgeModelCatalogItem {
  id: string;
  title: string;
  shortLabel: string;
  engine: ForgeHarnessId;
  agyModel: string | null;
  providerLabel: string;
  costBadge: string;
  zeroCostStrict: boolean;
  speedTier: "instant" | "balanced" | "deep";
  speedLabelPl: string;
  complexityFit: string;
  supportsWorktreeWrite: boolean;
  bestForPl: string;
  avoidWhenPl: string;
  examplesPl: string[];
}

export interface ForgeModelRouteRecommendation {
  id: string;
  title: string;
  shortLabel: string;
  engine: ForgeHarnessId;
  agyModel: string | null;
  mode: ForgeHarnessMode;
  costPolicy: ForgeCostPolicy;
  costBadge: string;
  speedTier: "instant" | "balanced" | "deep";
  speedLabelPl: string;
  zeroCostStrict: boolean;
  bestForPl: string;
  reasonPl: string;
}

export interface ForgeModelRouteResponse {
  ok: boolean;
  goal: string;
  difficulty: {
    level: "simple" | "medium" | "hard";
    labelPl: string;
    score: number;
    reasons: string[];
  };
  intent: {
    id: string;
    labelPl: string;
  };
  recommended: ForgeModelRouteRecommendation;
  daemonRecommendedEngine: string;
  alternatives: ForgeModelRouteRecommendation[];
  fallbackChain: string[];
  repoPrivacyPolicy?: RepoPrivacyPolicy;
  preferZeroCost?: boolean;
}

export const FALLBACK_FORGE_MODEL_CATALOG: ForgeModelCatalogItem[] = [
  {
    id: "qwen4_35b_opencode",
    title: "Qwen4 35B A3B (OpenCode CLI · NVIDIA NIM ×2)",
    shortLabel: "Qwen4 35B · OpenCode",
    engine: "opencode",
    agyModel: null,
    providerLabel: "NVIDIA NIM ×2 (rotacja)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "instant",
    speedLabelPl: "⚡ Błyskawiczny",
    complexityFit: "simple_medium",
    supportsWorktreeWrite: true,
    bestForPl: "Codzienne pisanie funkcji TypeScript/JS/Python, szybkie poprawki w 1–3 plikach, dopisywanie testów jednostkowych i praca w tle w Git worktree za 0 zł.",
    avoidWhenPl: "Bardzo rozległe przebudowy architektury obejmujące >8 powiązanych modułów lub subtelne wyścigi wielowątkowe.",
    examplesPl: ["Popraw walidację pola i dodaj test", "Dodaj prosty helper ES2019"],
  },
  {
    id: "qwen4_35b_qwen_code",
    title: "Qwen Code CLI (Qwen4 35B · NVIDIA NIM ×2)",
    shortLabel: "Qwen Code · NIM",
    engine: "qwen_code",
    agyModel: null,
    providerLabel: "NVIDIA NIM ×2 (stream-json)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "instant",
    speedLabelPl: "⚡ Błyskawiczny",
    complexityFit: "simple_medium",
    supportsWorktreeWrite: true,
    bestForPl: "Szybki agent terminalowy stream-json do refaktoryzacji pojedynczych modułów, skryptów Node/Bash i szybkich napraw błędów składni/typów za 0 zł.",
    avoidWhenPl: "Zadania wymagające głębokiego audytu bezpieczeństwa całego repozytorium.",
    examplesPl: ["Uporządkuj typy w jednym pliku", "Napraw błąd składni lub importu"],
  },
  {
    id: "forge_free_autopilot",
    title: "Forge Free Mesh Autopilot (Qwen4 35B + Nemotron 3.5 + Cohere Command-A)",
    shortLabel: "Forge Free Autopilot",
    engine: "forge_free_mesh",
    agyModel: null,
    providerLabel: "Zespół 4-rolny (0 PLN)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "balanced",
    speedLabelPl: "⚙ Zespół 4-rolny",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    bestForPl: "Pełny autonomiczny cykl Plan → Kod → Testy → Niezależna Recenzja Cross-Model (Cohere Command-A) z checkpointami i auto-rollbackiem przy koszcie 0.00 PLN.",
    avoidWhenPl: "Błyskawiczne pytania tylko do odczytu (użyj szybszego trybu Read-Only CLI).",
    examplesPl: ["Zbuduj nową funkcję z testami za 0 zł", "Napraw regresję z automatycznym rollbackiem"],
  },
  {
    id: "claude_sonnet_5_5_ultra",
    title: "Claude Sonnet 5.5 (High · Google AI Ultra)",
    shortLabel: "Claude Sonnet 5.5",
    engine: "claude_ultra",
    agyModel: "claude-sonnet-5-5-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "balanced",
    speedLabelPl: "⚙ Chirurgiczny kod",
    complexityFit: "medium_hard",
    supportsWorktreeWrite: true,
    bestForPl: "Najczystszy kod produkcyjny TypeScript/React/Electron, precyzyjna przebudowa komponentów UI, naprawa złożonych testów Vitest i bezbłędne diffy.",
    avoidWhenPl: "Trywialne literówki (szkoda limitu Ultra — użyj darmowego Qwen4 35B).",
    examplesPl: ["Refaktor modułu TypeScript i testów", "Precyzyjna naprawa błędu w React/Electron"],
  },
  {
    id: "claude_opus_5_5_ultra",
    title: "Claude Opus 5.5 (High · Google AI Ultra)",
    shortLabel: "Claude Opus 5.5",
    engine: "claude_ultra",
    agyModel: "claude-opus-5-5-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "🧠 Flagowy Architekt",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    bestForPl: "Najtrudniejsza architektura wieloplikowa, głębokie i nieoczywiste błędy systemowe, audyty bezpieczeństwa IPC/OAuth, trudne wyścigi asynchroniczne.",
    avoidWhenPl: "Drobne zmiany kosmetyczne lub proste skrypty pomocnicze (wolniejszy głębszy namysł).",
    examplesPl: ["Audyt bezpieczeństwa mostu IPC/OAuth", "Złożona architektura wielomodułowa"],
  },
  {
    id: "gemini_4_neon_ultra",
    title: "Gemini 4 Neon (High · Antigravity Ultra)",
    shortLabel: "Gemini 4 Neon",
    engine: "antigravity",
    agyModel: "gemini-4-neon-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "instant",
    speedLabelPl: "⚡ Szybki Agent Ultra",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    bestForPl: "Błyskawiczna orientacja w wielkim repozytorium, projektowanie nowoczesnych interfejsów UI/CSS, integracje API i szybka praca wielokrokowa.",
    avoidWhenPl: "Gdy wymagany jest tryb 100% offline na prywatnym kodzie klienta.",
    examplesPl: ["Nowy panel UI/CSS bez blur", "Integracja nowego endpointu API"],
  },
  {
    id: "gemini_4_hydrogen_ultra",
    title: "Gemini 4 Hydrogen (High · Antigravity Ultra)",
    shortLabel: "Gemini 4 Hydrogen",
    engine: "antigravity",
    agyModel: "gemini-4-hydrogen-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "🧠 Głęboka Logika",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    bestForPl: "Złożone algorytmy, matematyka, parsery, optymalizacja wydajności CPU/RAM, maszyny stanów i logika routingu.",
    avoidWhenPl: "Proste poprawki tekstowe i formatowanie.",
    examplesPl: ["Optymalizacja wydajności pętli/RAM", "Budowa złożonego parsera lub routera"],
  },
  {
    id: "gemini_orchestrator_ultra",
    title: "Gemini Pro Orchestrator (Neon · Antigravity Ultra)",
    shortLabel: "Gemini Orchestrator",
    engine: "antigravity",
    agyModel: "gemini-pro-orchestrator-neon",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "🧠 Orkiestrator Repo",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    bestForPl: "Planowanie i koordynacja dużych wdrożeń dotykających jednocześnie backendu, frontendu, mostu Electron i zestawu testów.",
    avoidWhenPl: "Szybkie poprawki w jednym pliku.",
    examplesPl: ["Wdrożenie pełnego modułu End-to-End", "Migracja architektury w całym repo"],
  },
  {
    id: "codex_exec_review",
    title: "OpenAI Codex CLI (exec & review · ChatGPT Sub)",
    shortLabel: "Codex CLI",
    engine: "codex",
    agyModel: null,
    providerLabel: "OpenAI Codex (ChatGPT Sub)",
    costBadge: "CHATGPT SUB",
    zeroCostStrict: false,
    speedTier: "balanced",
    speedLabelPl: "🔍 Sandbox & Code Review",
    complexityFit: "review_medium",
    supportsWorktreeWrite: true,
    bestForPl: "Rygorystyczny Code Review zmian Git (codex review), wykrywanie ukrytych regresji w diffach oraz autonomiczne zadania w izolowanym sandboxie.",
    avoidWhenPl: "Zadania wymagające specyficznego modelu Claude lub pracy offline.",
    examplesPl: ["Code review ostatnich zmian Git", "Sprawdź regresje w diffie"],
  },
  {
    id: "gemini_cli_free_eea",
    title: "Gemini CLI (Google OAuth / AI Studio Free EOG)",
    shortLabel: "Gemini CLI Free",
    engine: "gemini_cli",
    agyModel: null,
    providerLabel: "Google AI Studio (EOG Free)",
    costBadge: "0.00 PLN / OAUTH",
    zeroCostStrict: true,
    speedTier: "balanced",
    speedLabelPl: "⚙ Duży kontekst 120k",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    bestForPl: "Analiza dużych plików, dokumentacji technicznej, logów błędów i przegląd wielu modułów naraz w strumieniu stream-json.",
    avoidWhenPl: "Ścisła polityka Private Client Repo bez zgody na chmurę.",
    examplesPl: ["Przeanalizuj duży log i specyfikację", "Podsumuj zależności 20 plików"],
  },
  {
    id: "arena_3_models",
    title: "Arena Porównawcza (Do 3 Silników Równolegle)",
    shortLabel: "Arena 3 Silników",
    engine: "arena",
    agyModel: null,
    providerLabel: "Multi-Model Read-Only",
    costBadge: "MULTI-MODEL",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "⚔ 3 opinie równolegle",
    complexityFit: "compare",
    supportsWorktreeWrite: false,
    bestForPl: "Porównanie 3 niezależnych diagnoz trudnego błędu lub 3 propozycji architektury w bezpiecznym trybie Read-Only przed podjęciem decyzji.",
    avoidWhenPl: "Bezpośredni zapis zmian na dysk (Arena działa w trybie tylko do odczytu).",
    examplesPl: ["Porównaj 3 podejścia do cache", "Zderz diagnozy 3 modeli na bugu"],
  },
];

function foldRoutePl(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z");
}

function findCatalogItem(id: string): ForgeModelCatalogItem {
  return FALLBACK_FORGE_MODEL_CATALOG.find((m) => m.id === id) || FALLBACK_FORGE_MODEL_CATALOG[0];
}

function toRecLocal(item: ForgeModelCatalogItem, mode: ForgeHarnessMode, reasonPl: string): ForgeModelRouteRecommendation {
  return {
    id: item.id,
    title: item.title,
    shortLabel: item.shortLabel,
    engine: item.engine,
    agyModel: item.agyModel,
    mode,
    costPolicy: "zero_cost",
    costBadge: item.costBadge,
    speedTier: item.speedTier,
    speedLabelPl: item.speedLabelPl,
    zeroCostStrict: item.zeroCostStrict,
    bestForPl: item.bestForPl,
    reasonPl,
  };
}

/** Natychmiastowy lokalny podgląd routingu złożoności (0 ms, offline/jsdom-safe, ES2019). */
export function previewForgeModelRouteLocal(goal: string, preferZeroCost = false): ForgeModelRouteResponse {
  const cleanGoal = String(goal || "").trim();
  const f = foldRoutePl(cleanGoal);
  let intentId = "feature_build";
  let intentLabel = "Budowa funkcji i testów";
  if (/(porownaj|arena|trzy modele|3 modele|kilka podejsc)/.test(f)) {
    intentId = "compare_arena";
    intentLabel = "Porównanie wielu modeli (Arena)";
  } else if (/(code review|przejrzyj diff|przejrzyj zmiany|ocen kod|recenzj|sprawdz commit|\breview\b)/.test(f)) {
    intentId = "code_review";
    intentLabel = "Code Review i audyt zmian";
  } else if (/(bezpieczenstw|sekret|wyciek|\bxss\b|injection|\boauth\b|\bipc\b|uprawnieni|audyt)/.test(f)) {
    intentId = "security_audit";
    intentLabel = "Audyt bezpieczeństwa i uprawnień";
  } else if (/(literowk|komentarz|zmien nazw|drobna poprawk|ustaw wartosc|szybka poprawk)/.test(f)) {
    intentId = "quick_edit";
    intentLabel = "Szybka poprawka / 1 plik";
  } else if (/(napraw|\bblad\b|\bbug\b|crash|stack trace|nie dziala|regresj|wyscig|race condition|failing)/.test(f)) {
    intentId = "bug_hunt";
    intentLabel = "Diagnoza i naprawa błędu";
  } else if (/(architektur|orkiestracj|wieloplikow|podsystem|algorytm|wydajnosc|optymalizacj|migracj|parser)/.test(f)) {
    intentId = "architecture";
    intentLabel = "Architektura i głęboka przebudowa";
  } else if (/(interfejs|wyglad|komponent|widok|panel|\bcss\b|\bstyl\b|zakladk|uklad|matrix|\bui\b|\bux\b)/.test(f)) {
    intentId = "ui_ux";
    intentLabel = "Interfejs UI/UX i komponenty";
  } else if (f.length > 0 && f.length < 48 && !/(test|modul|api|baza|serwer|electron)/.test(f)) {
    intentId = "quick_edit";
    intentLabel = "Szybka poprawka / 1 plik";
  }

  let level: "simple" | "medium" | "hard" = "medium";
  let score = 46;
  if (intentId === "quick_edit") {
    level = "simple";
    score = 22;
  } else if (intentId === "architecture" || intentId === "security_audit") {
    level = "hard";
    score = 72;
  } else if (f.length > 140) {
    level = "hard";
    score = 68;
  } else if (!f) {
    level = "simple";
    score = 15;
  }

  const labelPl = level === "simple" ? "Proste" : level === "hard" ? "Złożone" : "Średnie";
  let item = findCatalogItem("claude_sonnet_5_5_ultra");
  let mode: ForgeHarnessMode = "write";
  let reasonPl = "Standardowa funkcja lub naprawa błędu — Claude Sonnet 5.5 daje najlepszy balans szybkości i jakości kodu TypeScript/React.";
  let daemonEng = "claude_ultra";

  if (intentId === "compare_arena") {
    item = findCatalogItem("arena_3_models");
    mode = "read_only";
    reasonPl = "Wykryto porównanie podejść — Arena uruchomi do 3 niezależnych silników równolegle w trybie Read-Only.";
    daemonEng = preferZeroCost ? "opencode" : "claude_ultra";
  } else if (intentId === "code_review") {
    if (preferZeroCost) {
      item = findCatalogItem("qwen4_35b_opencode");
      mode = "read_only";
      reasonPl = "Tryb 0.00 PLN: darmowy Qwen4 35B wykona szybki przegląd kodu bez modyfikacji plików.";
      daemonEng = "opencode";
    } else {
      item = findCatalogItem("codex_exec_review");
      mode = "review";
      reasonPl = "Codex CLI posiada dedykowany tryb codex review wykrywający regresje i błędy w diffie Git.";
      daemonEng = "codex";
    }
  } else if (preferZeroCost) {
    if (level === "simple") {
      item = findCatalogItem("qwen4_35b_opencode");
      reasonPl = "Proste zadanie w trybie 0.00 PLN: Qwen4 35B (NVIDIA NIM ×2) wykona zmianę błyskawicznie za 0 zł.";
      daemonEng = "opencode";
    } else {
      item = findCatalogItem("forge_free_autopilot");
      reasonPl = "Tryb 0.00 PLN: Forge Free Mesh uruchomi 4-rolny zespół (Qwen4 35B + testy + recenzent Cohere Command-A).";
      daemonEng = "opencode";
    }
  } else if (level === "simple") {
    item = findCatalogItem("qwen4_35b_opencode");
    reasonPl = "Drobna zmiana o niskiej złożoności — darmowy Qwen4 35B zrobi ją natychmiast i oszczędzi limit Ultra.";
    daemonEng = "opencode";
  } else if (intentId === "security_audit") {
    item = findCatalogItem("claude_opus_5_5_ultra");
    mode = /(napraw|wdroz|zabezpiecz|usun wyciek|dodaj ochrone)/.test(f) ? "write" : "read_only";
    reasonPl = "Audyt bezpieczeństwa wymaga najgłębszej analizy IPC/OAuth/sekretów — Claude Opus 5.5 jest do tego najlepszy.";
    daemonEng = "claude_ultra";
  } else if (intentId === "ui_ux") {
    item = findCatalogItem("gemini_4_neon_ultra");
    reasonPl = "Zadanie UI/UX — Gemini 4 Neon błyskawicznie pracuje na komponentach React i stylach Zero-Blur.";
    daemonEng = "antigravity";
  } else if (level === "hard" || intentId === "architecture") {
    if (/(algorytm|matemat|parser|wydajnosc|optymalizacj|router)/.test(f)) {
      item = findCatalogItem("gemini_4_hydrogen_ultra");
      reasonPl = "Algorytmy i optymalizacja wydajności — Gemini 4 Hydrogen ma najwyższą precyzję w głębokiej logice.";
      daemonEng = "antigravity";
    } else {
      item = findCatalogItem("claude_opus_5_5_ultra");
      reasonPl = "Wysoka złożoność architektoniczna — Claude Opus 5.5 najlepiej lokalizuje przyczyny źródłowe i chroni kontrakty.";
      daemonEng = "claude_ultra";
    }
  }

  const recommended = toRecLocal(item, mode, reasonPl);
  const freeAlt = toRecLocal(
    findCatalogItem(item.id === "qwen4_35b_opencode" ? "forge_free_autopilot" : "qwen4_35b_opencode"),
    "write",
    "Darmowa alternatywa (0.00 PLN FREE) oszczędzająca limit Ultra.",
  );
  const proAlt = toRecLocal(
    findCatalogItem(item.id === "claude_sonnet_5_5_ultra" ? "claude_opus_5_5_ultra" : "claude_sonnet_5_5_ultra"),
    "write",
    "Precyzyjna alternatywa inżynierska (Google AI Ultra).",
  );

  return {
    ok: true,
    goal: cleanGoal,
    difficulty: { level, labelPl, score, reasons: [] },
    intent: { id: intentId, labelPl: intentLabel },
    recommended,
    daemonRecommendedEngine: daemonEng,
    alternatives: [freeAlt, proAlt],
    fallbackChain: ["opencode", "qwen_code", "claude_ultra", "antigravity", "codex"].filter((e) => e !== daemonEng),
    preferZeroCost,
  };
}

export interface ForgeRepoInspectResponse {
  ok: boolean;
  repoRoot: string;
  profile?: {
    name?: string;
    git?: { isRepo?: boolean; branch?: string | null; head?: string | null; dirty?: boolean };
    frameworks?: string[];
  };
  totalFiles?: number;
  edgeCount?: number;
  coreModules?: string[];
}

export async function inspectForgeRepo(repoPath?: string): Promise<ForgeRepoInspectResponse | null> {
  try {
    const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
    const res = await forgeFetch<ForgeRepoInspectResponse>(`/api/repo/inspect${q}`);
    if (res && res.ok) return res;
  } catch {
    /* serwer offline lub brak dostępu */
  }
  return null;
}

export async function getForgeModelCatalog(): Promise<{ ok: boolean; catalog: ForgeModelCatalogItem[] }> {
  try {
    const res = await forgeFetch<{ ok: boolean; catalog: ForgeModelCatalogItem[] }>("/api/models/catalog");
    if (res && res.ok && Array.isArray(res.catalog) && res.catalog.length > 0) return res;
  } catch { /* fallback poniżej */ }
  return { ok: true, catalog: FALLBACK_FORGE_MODEL_CATALOG };
}

export async function routeForgeTaskModel(opts: {
  goal: string;
  preferZeroCost?: boolean;
  repoPath?: string;
}): Promise<ForgeModelRouteResponse> {
  try {
    const res = await forgeFetch<ForgeModelRouteResponse>("/api/models/route", {
      method: "POST",
      body: JSON.stringify({
        goal: opts.goal,
        preferZeroCost: Boolean(opts.preferZeroCost),
        repoPath: opts.repoPath || undefined,
      }),
    });
    if (res && res.ok && res.recommended) return res;
  } catch { /* fallback lokalny */ }
  return previewForgeModelRouteLocal(opts.goal, Boolean(opts.preferZeroCost));
}

export async function enqueueForgeDaemonJob(payload: {
  goal: string;
  engine?: ForgeHarnessId | "auto" | string;
  agyModel?: string;
  preferZeroCost?: boolean;
  fallbackEngines?: string[];
  repoPath?: string;
  effort?: "low" | "medium" | "high";
  timeoutMs?: number;
}): Promise<{ ok: boolean; job?: ForgeDaemonJob; routed?: ForgeModelRouteRecommendation; error?: string }> {
  return forgeFetch("/api/daemon/enqueue", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function applyForgeDaemonJob(jobId: string): Promise<{ ok: boolean; appliedCount?: number; job?: ForgeDaemonJob; error?: string }> {
  return forgeFetch(`/api/daemon/jobs/${encodeURIComponent(jobId)}/apply`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function discardForgeDaemonJob(jobId: string): Promise<{ ok: boolean; job?: ForgeDaemonJob; error?: string }> {
  return forgeFetch(`/api/daemon/jobs/${encodeURIComponent(jobId)}/discard`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function loginForgeHarness(harnessId: string): Promise<{
  ok: boolean;
  harnessId?: string;
  terminal?: string;
  message?: string;
  error?: string;
}> {
  return forgeFetch("/api/harnesses/login", {
    method: "POST",
    body: JSON.stringify({ harnessId }),
  });
}

/** Subskrybuj żywy strumień zdarzeń SSE z automatycznym wznawianiem po utracie połączenia i dogonieniem stanu przez REST. */
export function subscribeForgeRun(
  runId: string,
  repoPath: string | undefined,
  onUpdate: (state: ForgeRunState) => void,
): () => void {
  let closed = false;
  let activeCtrl: AbortController | null = null;
  let retryDelayMs = 800;
  let terminalReached = false;
  const TERMINAL = new Set(["completed", "blocked", "failed", "paused", "waiting_approval"]);

  const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

  (async () => {
    while (!closed && !terminalReached) {
      activeCtrl = new AbortController();
      try {
        const sess = await ensureSession();
        const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
        const res = await fetch(`${sess.url}/api/runs/${encodeURIComponent(runId)}/events${q}`, {
          headers: { "X-Forge-Token": sess.token, "X-Forge-Client": "jarvis-ui" },
          signal: activeCtrl.signal,
        });
        if (res.status === 401) {
          cachedSession = null;
          throw new Error("SSE session expired");
        }
        if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);
        retryDelayMs = 800;

        // Dogonienie ewentualnych pominiętych zdarzeń po wznowieniu połączenia
        try {
          const latest = await getForgeRun(runId, repoPath);
          if (latest && latest.run && !closed) {
            onUpdate(latest.run);
            if (TERMINAL.has(latest.run.status)) {
              terminalReached = true;
              break;
            }
          }
        } catch { /* ignore transient catch-up error */ }

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let idx = buf.indexOf("\n\n");
          while (idx !== -1) {
            const frame = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const dataLines = frame.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
            if (dataLines.length) {
              try {
                const parsed = JSON.parse(dataLines.join("\n"));
                if (parsed && parsed.state && parsed.state.id) {
                  const st = parsed.state as ForgeRunState;
                  onUpdate(st);
                  if (TERMINAL.has(st.status)) terminalReached = true;
                }
              } catch { /* ignore malformed frame */ }
            }
            idx = buf.indexOf("\n\n");
          }
        }
      } catch {
        if (closed) break;
      }

      if (!closed && !terminalReached) {
        await sleep(retryDelayMs);
        retryDelayMs = Math.min(8000, Math.round(retryDelayMs * 1.6));
      }
    }
  })();

  return () => {
    closed = true;
    try { activeCtrl?.abort(); } catch { /* ignore */ }
  };
}

// === Daily Free-Quota Self-Improvement Engine (0,00 PLN) ===

export interface ForgeDailyImproverFinding {
  title: string;
  targetFile: string;
  problem: string;
  solution: string;
  priority: "high" | "medium" | "low";
  risk: "low" | "medium" | "high";
  approvedByCritic: boolean;
  criticReason?: string;
}

export interface ForgeDailyImproverRun {
  id: string;
  date: string;
  at: string;
  focus: string;
  focusLabelPl?: string;
  modelsUsed: string[];
  callsMade: number;
  estimatedCostPln: number;
  provenance: string;
  status: string;
  findings: ForgeDailyImproverFinding[];
  hardVoiceTestCases?: Array<{ phrase: string; expectedCategory: string; note?: string }>;
  queuedJobId: string | null;
}

export interface ForgeDailyImproverProvider {
  id: string;
  label: string;
  configured: boolean;
  keyCount: number;
  models: string[];
  allowed: boolean;
  status: string;
  quarantineReason: string | null;
  todayCalls: number;
  todayOk: number;
}

export interface ForgeDailyImproverStatus {
  ok: boolean;
  costPolicy: "zero_cost";
  estimatedCostPln: number;
  today?: string;
  config?: {
    enabled: boolean;
    dailyTime: string;
    maxCallsPerDay: number;
    autoQueueWorktree: boolean;
    costPolicy: "zero_cost";
    focusRotation: string[];
  };
  todayQuota?: { totalCalls: number; estimatedCostPln: number };
  remainingCallsToday?: number;
  providers?: ForgeDailyImproverProvider[];
  runs?: ForgeDailyImproverRun[];
  latestRun?: ForgeDailyImproverRun | null;
  error?: string;
}

export async function fetchDailyImproverStatus(repoPath?: string): Promise<ForgeDailyImproverStatus> {
  try {
    const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
    return await forgeFetch<ForgeDailyImproverStatus>(`/api/daily-improver/status${q}`, { method: "GET" });
  } catch (err) {
    return {
      ok: false,
      costPolicy: "zero_cost",
      estimatedCostPln: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// === Non-Stop 24/7 Autonomous Free-Tier Queue (0,00 PLN) ===

export interface ForgeEntityNotebook {
  whatPl: string;
  whereFiles: string[];
  whereSymbols?: string[];
  howItWorksPl: string;
  doNotRebuildPl?: string;
  userNotesPl: string;
  supervisorNotesPl: string;
  alreadyBuiltWarningPl?: string;
  lastCommitSha?: string | null;
  updatedAt?: string | null;
  updatedBy?: "system" | "user" | "supervisor" | string;
}

export interface ForgeNonstopQueueTask {
  id: string;
  order: number;
  epoch: number;
  category: string;
  categoryLabelPl: string;
  title: string;
  prompt: string;
  targetFiles: string[];
  verifyTestFile?: string;
  status: "PENDING" | "RUNNING" | "WAITING_QUOTA" | "COMPLETED" | "READY_TO_APPLY" | "SKIPPED_SAFE";
  statusBadgeTier?: string;
  statusBadgeLabelPl?: string;
  notebook?: ForgeEntityNotebook;
  custom?: boolean;
  attempts?: number;
  lastError?: string | null;
  lastModel?: string | null;
  lastCommitSha?: string | null;
  changedFiles?: string[];
  harmonyRationale?: ForgeHarmonyRationale | null;
  updatedAt?: string | null;
  finishedAt?: string | null;
}

export interface ForgeHarmonyRationale {
  primaryFile: string;
  subsystemPl: string;
  purposePl: string;
  whyThisTaskPl: string;
  callers: string[];
  dependencies: string[];
  exportedSymbols: string[];
  invariantsPl: string[];
}

export interface ForgeLiveJarvisSyncStatus {
  status: "idle" | "building" | "synced" | "error";
  lastSyncedCommitSha: string | null;
  lastSyncedTitle: string | null;
  lastSyncedAt: string | null;
  syncedCount: number;
  lastDurationMs: number | null;
  lastError: string | null;
}

export interface ForgeQuotaTelemetryItem {
  id: string;
  label: string;
  status: "ready" | "cooldown" | "not_configured" | "billing_quarantine" | "auth_error";
  hasKey: boolean;
  keyPoolSize: number;
  remainingRequests: number | null;
  limitRequests: number | null;
  remainingTokens: number | null;
  limitTokens: number | null;
  cloudflareNeurons: { used: number; limit: number; remaining: number } | null;
  sessionCalls: number;
  sessionSuccesses: number;
  sessionRateLimits: number;
  sessionTokens: number;
  lastModel: string | null;
  lastCallAt: string | null;
  cooldownRemainingSec: number;
  resetAtIso: string | null;
  isDailyLimit: boolean;
  resetWindowLabelPl: string;
}

export interface ForgeCognitiveStats {
  lessonsCount: number;
  factsCount: number;
  fileProfilesCount: number;
  insightsCount: number;
}

export interface ForgeSupervisorReport {
  ok: boolean;
  usedLlm?: boolean;
  reviewerModel?: string;
  coherenceScore?: number;
  harmonyScore?: number;
  lateralFindings?: string[];
  verdictPl?: string;
  factsAdded?: number;
  lessonsAdded?: number;
  queuedTasks?: Array<{ id: string; title: string; verifyTestFile: string }>;
  checkedAt?: string;
}

export interface ForgeLiveActivity {
  taskId: string;
  title: string;
  categoryLabelPl: string;
  phase: string;
  stepLabelPl: string;
  activeModel: string;
  lastToolAction: string;
  startedAt: string;
  elapsedSec: number;
  modifiedFiles: string[];
  liveDiffText: string;
  harmonyRationale?: ForgeHarmonyRationale | null;
}

export interface ForgeSelfHealStats {
  totalHeals: number;
  lastHealAt: string | null;
  recentHeals: Array<{ at: string; msg: string }>;
}

export interface ForgeRecentCommit {
  shortSha: string;
  fullSha: string;
  subject: string;
  relTime: string;
  isAutonomous: boolean;
  canSafeRevert: boolean;
  totalAdded: number;
  totalDeleted: number;
  filesCount: number;
  files: Array<{ path: string; added: number; deleted: number; isTest: boolean }>;
  diffPatch: string;
}

export type ApexRouterMode = "ultra_codex" | "paid_cloud" | "competitive_dual";

export interface ForgeApexStage {
  step: number;
  rolePl: string;
  model: string;
  engine: ForgeHarnessId;
  agyModel: string | null;
  whyPl: string;
}

export interface ForgeApexPreview {
  ok: boolean;
  mode: ApexRouterMode;
  costPolicy: ForgeCostPolicy;
  userApprovedPaidRequired: boolean;
  competitiveDualWorktree: boolean;
  sessionBudgetCapUsd: number;
  estimatedQualityLabelPl: string;
  stages: ForgeApexStage[];
}

export interface ForgeNonstopQueueStatus {
  ok: boolean;
  costPolicy: "zero_cost";
  estimatedCostPln: number;
  queueState?: "IDLE" | "RUNNING" | "PAUSED_BY_USER" | "YIELDING_TO_USER" | "WAITING_FOR_FREE_QUOTA";
  config?: {
    enabled: boolean;
    autoApplyVerified: boolean;
    autoCommitVerified?: boolean;
    pauseBetweenTasksSec: number;
    maxRepairAttempts: number;
    costPolicy: "zero_cost";
  };
  epoch?: number;
  counts?: {
    total: number;
    pending: number;
    running: number;
    waitingQuota: number;
    completed: number;
    readyToApply: number;
    skippedSafe: number;
  };
  currentTask?: ForgeNonstopQueueTask | null;
  nextQuotaResumeAt?: string | null;
  lastQuotaReason?: string | null;
  lastCommitSha?: string | null;
  lastSupervisorReport?: ForgeSupervisorReport | null;
  cognitiveStats?: ForgeCognitiveStats;
  quotaTelemetry?: ForgeQuotaTelemetryItem[];
  liveActivity?: ForgeLiveActivity | null;
  selfHealStats?: ForgeSelfHealStats;
  liveJarvisSync?: ForgeLiveJarvisSyncStatus;
  projectsSummary?: ForgeProjectsSummary;
  weakPointsSummary?: ForgeWeakPointsSummary;
  lastSummary?: string | null;
  quotaStatus?: {
    anyReadyNow: boolean;
    readyProviders: string[];
    earliestResetMs: number | null;
    earliestResetIso: string | null;
    cooldownProviders: Array<{ id: string; resetAtIso: string; remainingSec: number; reason?: string }>;
  } | null;
  upcomingTasks?: ForgeNonstopQueueTask[];
  recentTasks?: ForgeNonstopQueueTask[];
  error?: string;
}

export async function fetchNonstopQueueStatus(repoPath?: string): Promise<ForgeNonstopQueueStatus> {
  try {
    const q = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
    return await forgeFetch<ForgeNonstopQueueStatus>(`/api/nonstop-queue/status${q}`, { method: "GET" });
  } catch (err) {
    return {
      ok: false,
      costPolicy: "zero_cost",
      estimatedCostPln: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function updateNonstopQueueConfig(patch: {
  enabled?: boolean;
  autoApplyVerified?: boolean;
  autoCommitVerified?: boolean;
  pauseBetweenTasksSec?: number;
  repoPath?: string;
}): Promise<ForgeNonstopQueueStatus> {
  try {
    return await forgeFetch<ForgeNonstopQueueStatus>("/api/nonstop-queue/config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
  } catch (err) {
    return {
      ok: false,
      costPolicy: "zero_cost",
      estimatedCostPln: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function enqueueNonstopCustomTask(payload: {
  title: string;
  prompt: string;
  category?: string;
  targetFiles?: string[];
  verifyTestFile?: string;
  priorityFront?: boolean;
  repoPath?: string;
}): Promise<{ ok: boolean; task?: ForgeNonstopQueueTask; status?: ForgeNonstopQueueStatus; error?: string }> {
  try {
    return await forgeFetch("/api/nonstop-queue/enqueue", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function triggerNonstopQueueTick(repoPath?: string): Promise<{
  ok: boolean;
  started?: boolean;
  reason?: string;
  status?: ForgeNonstopQueueStatus;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/nonstop-queue/tick", {
      method: "POST",
      body: JSON.stringify({ repoPath: repoPath || undefined }),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function resetNonstopQueueTask(taskId: string, repoPath?: string): Promise<ForgeNonstopQueueStatus> {
  try {
    return await forgeFetch<ForgeNonstopQueueStatus>("/api/nonstop-queue/reset-task", {
      method: "POST",
      body: JSON.stringify({ taskId, repoPath: repoPath || undefined }),
    });
  } catch (err) {
    return {
      ok: false,
      costPolicy: "zero_cost",
      estimatedCostPln: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function resetSkippedNonstopTasks(repoPath?: string): Promise<{
  ok: boolean;
  resetCount?: number;
  status?: ForgeNonstopQueueStatus;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/nonstop-queue/reset-skipped", {
      method: "POST",
      body: JSON.stringify({ repoPath: repoPath || undefined }),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// === Własne modele Ollama (Lokalne i LAN · 0,00 PLN) ===

export interface ForgeOllamaPullState {
  status: "idle" | "pulling" | "done" | "error";
  model: string | null;
  message: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ForgeOllamaModelsState {
  ok: boolean;
  online: boolean;
  endpoint: string;
  installedModels: string[];
  customModels: string[];
  roleModels: {
    architect: string;
    developer: string;
    debugger: string;
    reviewer: string;
  };
  pullState: ForgeOllamaPullState;
  error?: string;
}

export async function fetchForgeOllamaModels(probe = true): Promise<ForgeOllamaModelsState> {
  try {
    return await forgeFetch<ForgeOllamaModelsState>(`/api/ollama/models?probe=${probe ? "1" : "0"}`, {
      method: "GET",
    });
  } catch (err) {
    return {
      ok: false,
      online: false,
      endpoint: "http://127.0.0.1:11434",
      installedModels: [],
      customModels: [],
      roleModels: {
        architect: "qwen3:8b",
        developer: "qwen2.5-coder:7b",
        debugger: "qwen2.5-coder:7b",
        reviewer: "qwen3:8b",
      },
      pullState: { status: "idle", model: null, message: "", startedAt: null, finishedAt: null },
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function updateForgeOllamaConfig(patch: {
  endpoint?: string;
  addModel?: string;
  removeModel?: string;
  activeModel?: string;
  roleModels?: Partial<{ architect: string; developer: string; debugger: string; reviewer: string }>;
}): Promise<ForgeOllamaModelsState> {
  try {
    return await forgeFetch<ForgeOllamaModelsState>("/api/ollama/config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
  } catch (err) {
    return {
      ok: false,
      online: false,
      endpoint: patch.endpoint || "http://127.0.0.1:11434",
      installedModels: [],
      customModels: [],
      roleModels: {
        architect: "qwen3:8b",
        developer: "qwen2.5-coder:7b",
        debugger: "qwen2.5-coder:7b",
        reviewer: "qwen3:8b",
      },
      pullState: { status: "idle", model: null, message: "", startedAt: null, finishedAt: null },
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function pullForgeOllamaModel(model: string): Promise<{
  ok: boolean;
  pullState?: ForgeOllamaPullState;
  state?: ForgeOllamaModelsState;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/ollama/pull", {
      method: "POST",
      body: JSON.stringify({ model }),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function runDailyImproverCycle(opts: {
  focus?: string;
  repoPath?: string;
  autoQueueWorktree?: boolean;
} = {}): Promise<{ ok: boolean; skipped?: boolean; reason?: string; run?: ForgeDailyImproverRun; status?: ForgeDailyImproverStatus; error?: string }> {
  try {
    return await forgeFetch(`/api/daily-improver/run`, {
      method: "POST",
      body: JSON.stringify(opts),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function triggerNonstopSelfHeal(): Promise<{
  ok: boolean;
  healedActions?: string[];
  resetStaleRunning?: number;
  selfHealStats?: ForgeSelfHealStats;
  status?: ForgeNonstopQueueStatus;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/nonstop-queue/self-heal", {
      method: "POST",
      body: JSON.stringify({}),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchRecentForgeCommits(limit = 8): Promise<{ ok: boolean; commits: ForgeRecentCommit[]; error?: string }> {
  try {
    return await forgeFetch(`/api/forge/recent-commits?limit=${Math.max(1, Math.min(20, limit))}`, { method: "GET" });
  } catch (err) {
    return { ok: false, commits: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export async function revertForgeCommit(sha: string): Promise<{
  ok: boolean;
  revertedSha?: string;
  newHeadSha?: string;
  subject?: string;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/forge/revert-commit", {
      method: "POST",
      body: JSON.stringify({ sha }),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchApexRouterPreview(params: {
  goal?: string;
  mode?: ApexRouterMode;
  budgetCapUsd?: number;
}): Promise<ForgeApexPreview> {
  const qs = new URLSearchParams({
    goal: params.goal || "",
    mode: params.mode || "ultra_codex",
    budgetCapUsd: String(params.budgetCapUsd || 2),
  });
  try {
    return await forgeFetch<ForgeApexPreview>(`/api/router/apex-preview?${qs.toString()}`, { method: "GET" });
  } catch {
    return {
      ok: false,
      mode: params.mode || "ultra_codex",
      costPolicy: params.mode === "paid_cloud" ? "allow_paid" : "zero_cost",
      userApprovedPaidRequired: params.mode === "paid_cloud",
      competitiveDualWorktree: params.mode === "competitive_dual",
      sessionBudgetCapUsd: params.mode === "paid_cloud" ? (params.budgetCapUsd || 2) : 0,
      estimatedQualityLabelPl: "Rada Flagowców (podgląd offline)",
      stages: [],
    };
  }
}

export async function triggerForgeSupervisorReview(): Promise<{
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  report?: ForgeSupervisorReport;
  status?: ForgeNonstopQueueStatus;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/supervisor/observe", {
      method: "POST",
      body: JSON.stringify({}),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function saveForgeProviderKey(payload: {
  providerId: string;
  apiKey: string;
  appendPool?: boolean;
  repoPath?: string;
}): Promise<{
  ok: boolean;
  providerId?: string;
  envName?: string;
  keyPoolSize?: number;
  maskedHint?: string;
  providers?: ForgeProviderStatus[];
  accounts?: ForgeAccountInfo[];
  harnesses?: ForgeCliHarnessInfo[];
  error?: string;
}> {
  try {
    return await forgeFetch("/api/providers/save-key", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function updateDailyImproverConfig(patch: {
  enabled?: boolean;
  dailyTime?: string;
  maxCallsPerDay?: number;
  autoQueueWorktree?: boolean;
  repoPath?: string;
}): Promise<ForgeDailyImproverStatus> {
  try {
    return await forgeFetch<ForgeDailyImproverStatus>(`/api/daily-improver/config`, {
      method: "POST",
      body: JSON.stringify(patch),
    });
  } catch (err) {
    return {
      ok: false,
      costPolicy: "zero_cost",
      estimatedCostPln: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// === Zakładka Projekty, Autonomiczna Checklista i Potwierdzenia Nadzorcy ===

export type ForgeProjectWorkingStatus = "WORKS_VERIFIED" | "PARTIAL_WORKS" | "IN_BUILD" | "ISSUE_DETECTED";
export type ForgeProjectChecklistKind = "module" | "wish" | "prompt" | "test_contract";
export type ForgeProjectChecklistStatus = "VERIFIED_DONE" | "IN_PROGRESS_PARTIAL" | "PENDING" | "NEEDS_FIX";

export interface ForgeProjectChecklistItem {
  id: string;
  kind: ForgeProjectChecklistKind;
  titlePl: string;
  prompt: string;
  targetFiles: string[];
  verifyTestFile?: string;
  categoryId?: string | null;
  linkedTaskIds?: string[];
  status: ForgeProjectChecklistStatus;
  statusBadgeTier?: string;
  statusBadgeLabelPl?: string;
  alreadyBuiltGuard?: boolean;
  notebook?: ForgeEntityNotebook;
  progressPct: number;
  evidencePl: string;
  manualConfirmedDone?: boolean;
  verifiedAt?: string | null;
}

export interface ForgeProjectConfirmedNote {
  id: string;
  milestoneKey: string;
  at: string;
  authorPl: string;
  statusBadge: string;
  notePl: string;
  evidencePl: string;
}

export interface ForgeProjectCard {
  id: string;
  title: string;
  descriptionPl: string;
  custom?: boolean;
  verifyTestFile?: string;
  createdAt: string;
  updatedAt: string;
  lastVerifiedAt?: string | null;
  lastTestProbeOk?: boolean | null;
  lastTestProbeAt?: string | null;
  lastTestProbeSummaryPl?: string;
  checklist: ForgeProjectChecklistItem[];
  confirmedNotes: ForgeProjectConfirmedNote[];
  whatIsDonePl: string;
  doesItWorkPl: string;
  whatIsLeftPl: string;
  workingStatus: ForgeProjectWorkingStatus;
  statusBadgeTier?: string;
  statusBadgeLabelPl?: string;
  alreadyBuiltGuard?: boolean;
  notebook?: ForgeEntityNotebook;
  overallProgressPct: number;
}

export interface ForgeProjectsSummary {
  totalProjects: number;
  verifiedWorkingProjects: number;
  totalChecklistItems: number;
  completedChecklistItems: number;
  partialChecklistItems: number;
  overallPct: number;
}

export interface ForgeProjectsSnapshot {
  ok: boolean;
  digestPath?: string;
  lastControlledReviewAt?: string | null;
  updatedAt?: string;
  summary: ForgeProjectsSummary;
  projects: ForgeProjectCard[];
  error?: string;
}

export async function fetchForgeProjects(): Promise<ForgeProjectsSnapshot> {
  try {
    return await forgeFetch<ForgeProjectsSnapshot>("/api/projects", { method: "GET" });
  } catch (err) {
    return {
      ok: false,
      summary: {
        totalProjects: 0,
        verifiedWorkingProjects: 0,
        totalChecklistItems: 0,
        completedChecklistItems: 0,
        partialChecklistItems: 0,
        overallPct: 0,
      },
      projects: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function createForgeProject(payload: {
  title: string;
  descriptionPl: string;
  checklistItems?: string[];
  targetFiles?: string[];
  verifyTestFile?: string;
  autoEnqueue?: boolean;
}): Promise<{ ok: boolean; project?: ForgeProjectCard; snapshot?: ForgeProjectsSnapshot; error?: string }> {
  try {
    return await forgeFetch("/api/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function addForgeProjectChecklistItem(payload: {
  projectId: string;
  titlePl: string;
  kind?: ForgeProjectChecklistKind;
  prompt?: string;
  targetFiles?: string[];
  verifyTestFile?: string;
  autoEnqueue?: boolean;
}): Promise<{ ok: boolean; item?: ForgeProjectChecklistItem; snapshot?: ForgeProjectsSnapshot; error?: string }> {
  try {
    return await forgeFetch("/api/projects/item", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function verifyForgeProjectsNow(payload: {
  projectId?: string | null;
  runVitestProbe?: boolean;
} = {}): Promise<{ ok: boolean; verifiedCount?: number; snapshot?: ForgeProjectsSnapshot; error?: string }> {
  try {
    return await forgeFetch("/api/projects/verify", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface ForgeSaveNotebookPayload {
  projectId: string;
  itemId?: string | null;
  whatPl?: string;
  whereFiles?: string[] | string;
  whereSymbols?: string[] | string;
  howItWorksPl?: string;
  doNotRebuildPl?: string;
  userNotesPl?: string;
  supervisorNotesPl?: string;
}

export async function saveForgeProjectNotebook(
  payload: ForgeSaveNotebookPayload,
): Promise<{ ok: boolean; notebook?: ForgeEntityNotebook; snapshot?: ForgeProjectsSnapshot; error?: string }> {
  try {
    return await forgeFetch("/api/projects/notebook", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchForgeAlreadyBuiltRegistry(): Promise<{
  ok: boolean;
  registry: Array<{
    projectId: string;
    projectTitle: string;
    itemId: string;
    titlePl: string;
    status: string;
    progressPct: number;
    statusBadgeTier: string;
    statusBadgeLabelPl: string;
    whereFiles: string[];
    whereSymbols: string[];
    howItWorksPl: string;
    doNotRebuildPl: string;
    userNotesPl: string;
    lastCommitSha: string | null;
  }>;
  briefText: string;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/projects/already-built", { method: "GET" });
  } catch (err) {
    return {
      ok: false,
      registry: [],
      briefText: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface ForgeSaveTaskNotebookPayload {
  taskId: string;
  whatPl?: string;
  whereFiles?: string[] | string;
  howItWorksPl?: string;
  userNotesPl?: string;
}

export async function saveForgeTaskNotebook(
  payload: ForgeSaveTaskNotebookPayload,
): Promise<{ ok: boolean; task?: ForgeNonstopQueueTask; status?: ForgeNonstopQueueStatus; error?: string }> {
  try {
    return await forgeFetch("/api/nonstop-queue/task-notebook", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// === Zakładki „Słabe punkty”, Łączenie Faktów i Pomysły (ETAP 1: FORGE -> ETAP 2: JARVIS) ===

export type ForgeRolloutStage = "STAGE_1_FORGE" | "STAGE_2_JARVIS";

export interface ForgeWeakPointError {
  id: string;
  fingerprint: string;
  detectedAt: string;
  updatedAt: string;
  targetArea: "FORGE" | "JARVIS";
  severity: "high" | "medium" | "low";
  file: string;
  titlePl: string;
  symptomPl: string;
  rootCausePl: string;
  status: "DETECTED" | "QUEUED" | "RESOLVED";
  linkedTaskId?: string | null;
  resolvedCommitSha?: string | null;
}

export interface ForgeErrorBornSolution {
  id: string;
  fingerprint: string;
  discoveredAt: string;
  targetArea: "FORGE" | "JARVIS";
  triggerErrorPl: string;
  betterSolutionPl: string;
  whyBetterPl: string;
  files: string[];
  verifyTestFile?: string;
  status: "DISCOVERED" | "QUEUED" | "APPLIED";
  linkedTaskId?: string | null;
  commitSha?: string | null;
}

export interface ForgeFactDiscovery {
  id: string;
  fingerprint: string;
  discoveredAt: string;
  factAPl: string;
  factBPl: string;
  combinedInsightPl: string;
  proposedActionPl: string;
  targetArea: "FORGE" | "JARVIS";
  targetFiles: string[];
  verifyTestFile?: string;
  confidencePct: number;
  status: "SYNTHESIZED" | "QUEUED" | "APPLIED";
  linkedTaskId?: string | null;
  commitSha?: string | null;
}

export interface ForgeIdeaVerification {
  verifiedGood: boolean;
  score: number;
  rolloutStage: ForgeRolloutStage;
  checks: {
    filesSafe: boolean;
    hasRealTest: boolean;
    atomicScope: boolean;
    notDuplicate: boolean;
    stageAssigned: boolean;
  };
  reasonPl: string;
}

export interface ForgeVerifiedEvolutionIdea {
  id: string;
  fingerprint: string;
  createdAt: string;
  originKind: "error_fix" | "better_solution" | "fact_link" | "supervisor" | "user";
  rolloutStage: ForgeRolloutStage;
  titlePl: string;
  rationalePl: string;
  prompt: string;
  targetFiles: string[];
  verifyTestFile: string;
  verification: ForgeIdeaVerification;
  status: "VERIFIED_QUEUED" | "VERIFIED_READY" | "IMPLEMENTED" | "REJECTED_BY_GATE";
  linkedTaskId?: string | null;
  implementedCommitSha?: string | null;
}

export interface ForgeWeakPointsSummary {
  totalErrors: number;
  openErrors: number;
  totalSolutions: number;
  totalFactDiscoveries: number;
  totalVerifiedIdeas: number;
  queuedIdeas: number;
  forgeIdeas: number;
  jarvisIdeas: number;
  autoEnqueueVerified: boolean;
}

export interface ForgeWeakPointsSnapshot {
  ok: boolean;
  digestPath?: string;
  updatedAt?: string;
  config: { autoEnqueueVerified: boolean; maxAutoQueuedPending: number };
  summary: ForgeWeakPointsSummary;
  detectedErrors: ForgeWeakPointError[];
  errorBornSolutions: ForgeErrorBornSolution[];
  factDiscoveries: ForgeFactDiscovery[];
  verifiedIdeas: ForgeVerifiedEvolutionIdea[];
  error?: string;
}

export async function fetchForgeWeakPoints(): Promise<ForgeWeakPointsSnapshot> {
  try {
    return await forgeFetch<ForgeWeakPointsSnapshot>("/api/weak-points", { method: "GET" });
  } catch (err) {
    return {
      ok: false,
      config: { autoEnqueueVerified: true, maxAutoQueuedPending: 8 },
      summary: {
        totalErrors: 0,
        openErrors: 0,
        totalSolutions: 0,
        totalFactDiscoveries: 0,
        totalVerifiedIdeas: 0,
        queuedIdeas: 0,
        forgeIdeas: 0,
        jarvisIdeas: 0,
        autoEnqueueVerified: true,
      },
      detectedErrors: [],
      errorBornSolutions: [],
      factDiscoveries: [],
      verifiedIdeas: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function analyzeForgeWeakPointsNow(): Promise<{
  ok: boolean;
  reviewerModel?: string;
  factDiscoveriesAdded?: number;
  snapshot?: ForgeWeakPointsSnapshot;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/weak-points/analyze", {
      method: "POST",
      body: JSON.stringify({}),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function proposeForgeEvolutionIdea(payload: {
  titlePl: string;
  rationalePl?: string;
  prompt?: string;
  targetFiles: string[];
  verifyTestFile: string;
  autoEnqueue?: boolean;
}): Promise<{
  ok: boolean;
  idea?: ForgeVerifiedEvolutionIdea;
  verification?: ForgeIdeaVerification;
  snapshot?: ForgeWeakPointsSnapshot;
  error?: string;
}> {
  try {
    return await forgeFetch("/api/weak-points/propose", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function updateForgeWeakPointsConfig(patch: {
  autoEnqueueVerified?: boolean;
  maxAutoQueuedPending?: number;
}): Promise<ForgeWeakPointsSnapshot> {
  try {
    return await forgeFetch<ForgeWeakPointsSnapshot>("/api/weak-points/config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
  } catch (err) {
    return {
      ok: false,
      config: { autoEnqueueVerified: true, maxAutoQueuedPending: 8 },
      summary: {
        totalErrors: 0,
        openErrors: 0,
        totalFactDiscoveries: 0,
        totalSolutions: 0,
        totalVerifiedIdeas: 0,
        queuedIdeas: 0,
        forgeIdeas: 0,
        jarvisIdeas: 0,
        autoEnqueueVerified: true,
      },
      detectedErrors: [],
      errorBornSolutions: [],
      factDiscoveries: [],
      verifiedIdeas: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type ForgeTaskTier = "free_auto" | "cli_agent" | "antigravity";

export interface ForgeBacklogTask {
  id: string;
  title: string;
  displayTitle: string;
  prompt: string;
  category: string;
  boardCategory: string;
  categoryLabelPl: string;
  tier: ForgeTaskTier;
  assignedAgent: string;
  safeForFreeAuto: boolean;
  tierReasonPl: string;
  status: string;
  custom?: boolean;
  claimedBy: string | null;
  claimedAt: string | null;
  completedBy: string | null;
  targetFiles: string[];
  verifyTestFile: string;
  order: number;
  updatedAt?: string | null;
  notebook?: { supervisorNotesPl?: string; userNotesPl?: string };
}

export interface ForgeBacklogSnapshot {
  ok: boolean;
  canonicalRepoPath: string;
  queueState: string;
  autoEnabled: boolean;
  autoApplyVerified: boolean;
  antigravityPromptPl: string;
  categories: Array<{ id: string; labelPl: string }>;
  tiers: Array<{ id: ForgeTaskTier; labelPl: string; shortPl: string; defaultAgent: string }>;
  counts: {
    total: number;
    open: number;
    byCategory: Record<string, number>;
    byTier: { free_auto: number; cli_agent: number; antigravity: number };
    byStatus: Record<string, number>;
  };
  tasks: ForgeBacklogTask[];
  error?: string;
}

export async function getForgeBacklog(params: {
  category?: string;
  tier?: string;
  status?: string;
  q?: string;
} = {}): Promise<ForgeBacklogSnapshot> {
  const qs = new URLSearchParams();
  if (params.category) qs.set("category", params.category);
  if (params.tier) qs.set("tier", params.tier);
  if (params.status) qs.set("status", params.status);
  if (params.q) qs.set("q", params.q);
  const query = qs.toString() ? `?${qs.toString()}` : "";
  return forgeFetch<ForgeBacklogSnapshot>(`/api/backlog${query}`);
}

export async function createForgeBacklogTask(payload: {
  title: string;
  prompt: string;
  category?: string;
  tier?: ForgeTaskTier | "";
  assignedAgent?: string;
  targetFiles?: string[];
  verifyTestFile?: string;
  priorityFront?: boolean;
}): Promise<{ ok: boolean; task?: ForgeBacklogTask; error?: string }> {
  return forgeFetch("/api/backlog/task", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function runForgeBacklogAction(payload: {
  taskId: string;
  action: "claim" | "unclaim" | "complete" | "reset" | "promote_top" | "set_tier" | "set_category" | "run_now_free" | "dispatch_cli";
  agent?: string;
  harnessId?: string;
  tier?: ForgeTaskTier;
  category?: string;
  summary?: string;
}): Promise<{ ok: boolean; task?: ForgeBacklogTask; durationMs?: number; result?: { summary?: string; error?: string; ok?: boolean }; error?: string }> {
  return forgeFetch("/api/backlog/task/action", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getForgeBacklogBrief(taskId: string, agent = ""): Promise<{ ok: boolean; brief?: string; error?: string }> {
  const qs = new URLSearchParams({ taskId });
  if (agent) qs.set("agent", agent);
  return forgeFetch(`/api/backlog/brief?${qs.toString()}`);
}

export * from "./forgeQuotaClient";
