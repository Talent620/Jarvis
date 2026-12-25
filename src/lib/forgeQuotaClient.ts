// === Klient Neural Fuel Quota Engine, Infinity Router i Second Brain FTS5 ===
// Wydzielony z monolitu forgeClient.ts — 100% zgodny z ES2019 (Chrome 79 / S9).

import { forgeFetch } from "./forgeClient";

export type ForgeInfinityMode = "FREE_LOCK" | "LOCAL_ONLY" | "SUBSCRIPTION" | "HYBRID";
export type ForgeQuotaReliability = "POTWIERDZONA" | "SZACOWANA" | "NIEZNANA" | "NIEAKTUALNA";
export type ForgeUiVerbosity = "basic" | "advanced" | "diagnostic";

export interface ForgeWarsawResetInfo {
  remainingSec: number | null;
  countdownPl: string;
  warsawClockPl: string;
  fullLabelPl: string;
}

export interface ForgeProviderQuotaCard {
  id: string;
  label: string;
  costTier?: string;
  status: string;
  hasKey: boolean;
  enabled: boolean;
  pinned: boolean;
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
  remainingPct: number | null;
  reliability: ForgeQuotaReliability;
  momentary?: {
    rpmRemaining: number | null;
    rpmLimit: number | null;
    rpmPct?: number | null;
    rpmResetAtIso?: string | null;
    tpmRemaining: number | null;
    tpmLimit: number | null;
    inFlight: number;
    reliability: ForgeQuotaReliability;
    labelPl: string;
  } | null;
  daily?: {
    rpdRemaining: number | null;
    rpdLimit: number | null;
    neuronsUsed: number | null;
    neuronsLimit: number | null;
    monthlyCallsUsed: number | null;
    monthlyCallsLimit: number | null;
    resetAtIso: string | null;
    warsawReset: ForgeWarsawResetInfo;
    reliability: ForgeQuotaReliability;
    pct?: number | null;
  } | null;
  warsawReset?: ForgeWarsawResetInfo | null;
  rawHeaders?: Record<string, string | null> | null;
}

export interface ForgeQuotaHudSnapshot {
  ok: boolean;
  infinityMode: ForgeInfinityMode;
  modeLabelPl: string;
  costPolicy: string;
  activeModel: string;
  activeProviderId: string | null;
  primaryFuel: {
    providerId: string;
    label: string;
    status: string;
    remainingPct: number | null;
    reliability: ForgeQuotaReliability;
    momentary: ForgeProviderQuotaCard["momentary"];
    daily: ForgeProviderQuotaCard["daily"];
    warsawReset: ForgeWarsawResetInfo | null;
    sessionCalls: number;
    cooldownRemainingSec: number;
  } | null;
  sessionCostPln: number;
  privacyPolicy: string;
  sandboxStatus: {
    supported: boolean;
    mode: string;
    reason?: string;
  };
  storageKind: string;
  providers: ForgeProviderQuotaCard[];
  readyCount: number;
  generatedAt: string;
}

export interface ForgePreFlightEstimate {
  ok: boolean;
  infinityMode: ForgeInfinityMode;
  estimatedCalls: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostPln: number;
  readyCount: number;
  enoughFuelProviders: string[];
  verdictPl: string;
  error?: string;
}

export interface ForgeSecondBrainEntry {
  id: string;
  kind: string;
  title: string;
  body: string;
  files: string[];
  privacy: "repo_local" | "private" | "public_safe";
  confidence: number;
  verifiedCount: number;
  updatedAt: string;
}

export async function fetchForgeQuotaHud(repoPath?: string): Promise<ForgeQuotaHudSnapshot> {
  const query = repoPath ? `?path=${encodeURIComponent(repoPath)}` : "";
  return forgeFetch<ForgeQuotaHudSnapshot>(`/api/quota/hud${query}`, { method: "GET" });
}

export async function setForgeInfinityMode(mode: ForgeInfinityMode): Promise<{
  ok: boolean;
  mode?: ForgeInfinityMode;
  costPolicy?: string;
  error?: string;
}> {
  return forgeFetch("/api/quota/mode", {
    method: "POST",
    body: JSON.stringify({ mode }),
  });
}

export async function toggleForgeProviderQuota(payload: {
  providerId: string;
  enabled?: boolean;
  pinned?: boolean;
}): Promise<{ ok: boolean; providerId: string; enabled: boolean; pinned: boolean }> {
  return forgeFetch("/api/quota/provider-toggle", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function estimateForgePreFlight(payload: {
  goal: string;
  targetFilesCount?: number;
  difficultyScore?: number;
  repoPath?: string;
}): Promise<ForgePreFlightEstimate> {
  return forgeFetch<ForgePreFlightEstimate>("/api/quota/preflight", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function listForgeMemoryEntries(params?: {
  repoPath?: string;
  kind?: string;
  query?: string;
}): Promise<{ ok: boolean; ftsKind: string; entries: ForgeSecondBrainEntry[] }> {
  const parts: string[] = [];
  if (params && params.repoPath) parts.push(`path=${encodeURIComponent(params.repoPath)}`);
  if (params && params.kind) parts.push(`kind=${encodeURIComponent(params.kind)}`);
  if (params && params.query) parts.push(`query=${encodeURIComponent(params.query)}`);
  const qs = parts.length > 0 ? `?${parts.join("&")}` : "";
  return forgeFetch(`/api/memory/entries${qs}`, { method: "GET" });
}

export async function deleteForgeMemoryEntry(id: string, repoPath?: string): Promise<{ ok: boolean; deleted: boolean }> {
  return forgeFetch("/api/memory/delete", {
    method: "POST",
    body: JSON.stringify({ id, repoPath }),
  });
}

export interface ForgeBeaconStatus {
  state: "working" | "waiting_quota" | "paused" | "stopped_safe" | "done" | "no_signal" | "error";
  headlinePl: string;
  doingPl: string;
  task: { index: number; total: number; titlePl: string; step: number; stepsTotal: number };
  progress: { taskPct: number; queuePct: number };
  eta: {
    taskSec: { low: number; high: number } | null;
    queueSec: { low: number; high: number } | null;
    finishAtLocal: string | null;
    basis: string;
    certainty: "Szacowane" | "Brak danych";
  };
  heartbeatAt: string | null;
  heartbeatAgeSec: number | null;
  engine: { namePl: string; costPl: string };
  quota: { pct: number | null; certainty: "Pewne (z serwera)" | "Szacowane" | "Brak danych"; resetAtLocal: string | null };
  needsYou: { count: number; reasonPl: string };
  consecutiveFailures?: number;
  ramGuard?: { totalMb: number; availableMb: number; usedPct: number; thresholdMb: number; ok: boolean; labelPl: string };
  counts?: { completed: number; waitingApply: number; pending: number; skipped: number; running: number; total: number };
}

export async function fetchForgeBeaconStatus(): Promise<ForgeBeaconStatus> {
  return forgeFetch<ForgeBeaconStatus>("/api/status/now", { method: "GET" });
}

export interface ForgeChangeCard {
  id: string;
  taskId: string;
  status: "waiting" | "applied" | "reverted" | "discarded";
  timePl: string;
  titlePl: string;
  whatPl: string;
  whyPl: string;
  beforeHumanPl: string;
  afterHumanPl: string;
  checks: string[];
  files: string[];
  addedLines: number;
  removedLines: number;
  codeDiff: string;
  commitSha: string | null;
  requiresHumanSecurityApproval: boolean;
  worktreeAvailable: boolean;
}

export interface ForgeChangesSnapshot {
  ok: boolean;
  appliedCount: number;
  waitingCount: number;
  revertedCount: number;
  cards: ForgeChangeCard[];
}

export async function fetchForgeChanges(): Promise<ForgeChangesSnapshot> {
  return forgeFetch<ForgeChangesSnapshot>("/api/changes", { method: "GET" });
}

export async function applyForgeChangeCard(taskId: string): Promise<{ ok: boolean; error?: string; changes?: ForgeChangesSnapshot }> {
  return forgeFetch("/api/changes/apply", { method: "POST", body: JSON.stringify({ taskId }) });
}

export async function discardForgeChangeCard(taskId: string): Promise<{ ok: boolean; error?: string; changes?: ForgeChangesSnapshot }> {
  return forgeFetch("/api/changes/discard", { method: "POST", body: JSON.stringify({ taskId }) });
}

export async function revertForgeChangeCard(taskId: string, sha: string | null): Promise<{ ok: boolean; error?: string; changes?: ForgeChangesSnapshot }> {
  return forgeFetch("/api/changes/revert", { method: "POST", body: JSON.stringify({ taskId, sha }) });
}

export async function pingAllForgeProvidersFree(): Promise<{
  ok: boolean;
  results: Array<{ id: string; label: string; ok: boolean; detailPl: string }>;
  checkedAt: string;
}> {
  return forgeFetch("/api/quota/ping-all", { method: "POST", body: JSON.stringify({}) });
}

export async function resetForgeSafetyBreaker(): Promise<{ ok: boolean }> {
  return forgeFetch("/api/nonstop-queue/reset-breaker", { method: "POST", body: JSON.stringify({}) });
}

export async function exportForgeMemoryBundle(includePrivate = false, repoPath?: string): Promise<{ ok: boolean; bundle: unknown }> {
  const parts: string[] = [];
  if (includePrivate) parts.push("includePrivate=1");
  if (repoPath) parts.push(`path=${encodeURIComponent(repoPath)}`);
  const qs = parts.length > 0 ? `?${parts.join("&")}` : "";
  return forgeFetch(`/api/memory/export${qs}`, { method: "GET" });
}
