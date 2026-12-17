/**
 * JARVIS OMNI-OWNER v3.2 — Klient IPC Omni + telemetria RTT i stan gęstości Studio (Faza 4.1).
 * 100% ES2019 safe — wyłącznie składnia zgodna z Chrome 79 / Samsung S9.
 */
import { useEffect, useState } from "react";

export type TacticalDensity = "compact" | "expanded";

export interface TacticalLayoutState {
  density: TacticalDensity;
  zenStage: boolean;
}

export interface OmniInvokeResult<T = unknown> {
  ok: boolean;
  result?: T;
  error?: string;
  code?: string;
  rttMs: number;
}

export interface QuotaLedgerRow {
  provider_id: string;
  model_id: string;
  cost_class: string;
  privacy_tier: string;
  rpm_limit: number;
  rpm_used: number;
  rpd_limit: number;
  rpd_used: number;
  tpm_limit: number;
  tpm_estimated: number;
  cooldown_until: number;
  quota_precision: string;
  avg_latency_ms: number;
  success_rate: number;
  total_calls: number;
  status: string;
  last_error: string | null;
  updated_at: string;
}

export interface ProbeFreeProvidersResult {
  checkedAt: string;
  results: Array<{
    providerId: string;
    modelId: string;
    status: string;
    latencyMs?: number;
    detail?: string;
  }>;
}

export interface ForgeTraceRoutingEntry {
  ts: string;
  layer: "routing";
  traceId: string;
  provider: string;
  model: string;
  costClass: string;
  privacyTier: string;
  limitState: string;
  ttftMs: number;
  switchReason: string | null;
}

export interface ForgeTraceExecutionEntry {
  ts: string;
  layer: "execution";
  traceId: string;
  step: string;
  gitDiff: string;
  exitCode: number;
  stderr: string;
  verificationArtifact: string | null;
  durationMs: number;
}

export interface ForgeTraceBundle {
  traceId: string;
  routing: ForgeTraceRoutingEntry[];
  execution: ForgeTraceExecutionEntry[];
  lastTs?: string;
}

export interface ForgeBacklogRecord {
  id: number;
  title: string;
  description: string;
  status: "TODO" | "IN_WORKTREE" | "READY_TO_APPLY" | "VERIFIED";
  scarId: number | null;
  graphEntityId: string | null;
  snapshot: {
    capturedAt?: string;
    activeView?: string;
    gitBranch?: string;
    commitSha?: string;
    recentErrors?: string[];
  };
  worktreeId: string | null;
  traceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CapabilityGapRecord {
  gapKey: string;
  detector: string;
  domain: string;
  summary: string;
  evidence: Record<string, unknown>;
  frequency: number;
  frictionScore: number;
  priorityScore: number;
  status: string;
  createdAt: number;
  updatedAt: number;
}

export interface GenomeRuleRecord {
  key: string;
  ruleText: string;
  confidence: number;
  sourceCount: number;
  updatedAt: number;
}

export interface ShadowCapabilityRecord {
  id: string;
  gapKey: string;
  title: string;
  description: string;
  codeArtifact: string | null;
  testArtifact: string | null;
  worktreeBranch: string | null;
  status: "SHADOW" | "INSTANT_REFLEX" | "REJECTED_QUARANTINED" | string;
  approvals: number;
  rejections: number;
  threshold: number;
  promotedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface OpportunityCardRecord {
  id: string;
  kind: string;
  sourceFile: string;
  relatedFile?: string;
  traceId?: string;
  title: string;
  summary: string;
  estimatedGain: string;
  riskLevel: "low" | "medium" | "high" | string;
  testMethod: string;
  confidence: number;
  patchDiff?: string;
  worktreeProof?: {
    verified?: boolean;
    verdict?: string;
    traceId?: string;
    worktreePath?: string;
  };
}

interface DesktopOmniBridge {
  omniCall?: (method: string, params?: Record<string, unknown>, timeoutMs?: number) => Promise<{ ok: boolean; result?: unknown; error?: string; code?: string }>;
}

const LAYOUT_STORAGE_KEY = "jarvis.tacticalStudioLayout.v1";

let lastIpcRttMs = 0;
const rttListeners = new Set<(rttMs: number) => void>();
const layoutListeners = new Set<() => void>();

function readInitialLayoutState(): TacticalLayoutState {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<TacticalLayoutState>;
        return {
          density: parsed.density === "expanded" ? "expanded" : "compact",
          zenStage: parsed.zenStage === true,
        };
      }
    }
  } catch {
    /* ignoruj brak storage */
  }
  return { density: "compact", zenStage: false };
}

let layoutState: TacticalLayoutState = readInitialLayoutState();

function syncBodyAttributes(state: TacticalLayoutState): void {
  if (typeof document === "undefined" || !document.body) return;
  document.body.setAttribute("data-ots-density", state.density);
  document.body.setAttribute("data-ots-zen", state.zenStage ? "true" : "false");
}

syncBodyAttributes(layoutState);

function persistLayoutState(next: TacticalLayoutState): void {
  layoutState = next;
  syncBodyAttributes(next);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* ignoruj brak storage */
  }
  layoutListeners.forEach((fn) => fn());
}

export function getTacticalLayoutState(): TacticalLayoutState {
  return layoutState;
}

export function setTacticalDensity(density: TacticalDensity): TacticalLayoutState {
  const next: TacticalLayoutState = { ...layoutState, density };
  persistLayoutState(next);
  return next;
}

export function toggleTacticalDensity(): TacticalLayoutState {
  return setTacticalDensity(layoutState.density === "compact" ? "expanded" : "compact");
}

export function setZenStage(zenStage: boolean): TacticalLayoutState {
  const next: TacticalLayoutState = { ...layoutState, zenStage: Boolean(zenStage) };
  persistLayoutState(next);
  return next;
}

export function toggleZenStage(): TacticalLayoutState {
  return setZenStage(!layoutState.zenStage);
}

export function useTacticalLayoutState(): TacticalLayoutState {
  const [snap, setSnap] = useState<TacticalLayoutState>(() => layoutState);
  useEffect(() => {
    syncBodyAttributes(layoutState);
    const fn = () => setSnap({ ...layoutState });
    layoutListeners.add(fn);
    return () => {
      layoutListeners.delete(fn);
    };
  }, []);
  return snap;
}

export function getLastIpcRttMs(): number {
  return lastIpcRttMs;
}

export function subscribeIpcTelemetry(fn: (rttMs: number) => void): () => void {
  rttListeners.add(fn);
  return () => {
    rttListeners.delete(fn);
  };
}

function nowPerfMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

export function hasDesktopOmniBridge(): boolean {
  if (typeof window === "undefined") return false;
  const d = (window as unknown as { jarvisDesktop?: DesktopOmniBridge }).jarvisDesktop;
  return Boolean(d && typeof d.omniCall === "function");
}

/**
 * Wywołuje metodę Omni Service przez most Electron `omniCall` i mierzy opóźnienie RTT (ms).
 * W środowisku bez mostu Electron zwraca czyste `ok: false` bez rzucania wyjątku.
 */
export async function omniInvoke<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs?: number,
): Promise<OmniInvokeResult<T>> {
  const t0 = nowPerfMs();
  const d = typeof window !== "undefined"
    ? (window as unknown as { jarvisDesktop?: DesktopOmniBridge }).jarvisDesktop
    : undefined;
  if (!d || typeof d.omniCall !== "function") {
    const elapsed = Math.max(1, Math.round(nowPerfMs() - t0));
    return { ok: false, error: "Brak mostu Electron (jarvisDesktop.omniCall).", code: "NO_OMNI_BRIDGE", rttMs: elapsed };
  }
  try {
    const res = await d.omniCall(method, params, timeoutMs);
    const rttMs = Math.max(1, Math.round(nowPerfMs() - t0));
    lastIpcRttMs = rttMs;
    rttListeners.forEach((fn) => fn(rttMs));
    return {
      ok: Boolean(res && res.ok),
      result: res?.result as T | undefined,
      error: res?.error,
      code: res?.code,
      rttMs,
    };
  } catch (err) {
    const rttMs = Math.max(1, Math.round(nowPerfMs() - t0));
    lastIpcRttMs = rttMs;
    rttListeners.forEach((fn) => fn(rttMs));
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      code: "IPC_ERROR",
      rttMs,
    };
  }
}
