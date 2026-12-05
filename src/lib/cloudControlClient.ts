export type CloudServiceState = "online" | "offline" | "error" | "starting" | "degraded" | "unknown";

export interface CloudControlSnapshot {
  sampledAt: string;
  host: { hostname: string; platform: string; arch: string; cores: number; loadAvg: number[]; unit: string; controlUnit: string };
  services: Record<string, { state: CloudServiceState; detail?: string; [key: string]: unknown }>;
  resources: {
    cpuPercent: number | null;
    cpuTemperatureC: number | null;
    temperatureSensor: string | null;
    memory: { totalBytes: number; usedBytes: number; availableBytes: number; percent: number | null } | null;
    disk: { totalBytes: number; usedBytes: number; availableBytes: number; percent: number | null } | null;
    gpu: { state: CloudServiceState; name: string | null; vramTotalMiB?: number | null; vramUsedMiB?: number | null; utilizationPercent?: number | null; temperatureC?: number | null; detail?: string };
    power: { current: string; supported: string[] };
  };
  activeServices: string[];
  colabBudget: {
    sessionLimitCu: number;
    workerSessionLimitCu: number | null;
    sessionMaxMinutes: number;
    autoStopOnLimit: boolean;
    monthlyLimitCu: number;
    monthlyUsedCu: number;
    monthlyRemainingCu: number | null;
    monthlyLedgerValid: boolean;
    sessionUptimeSec: number;
    spentCu: number | null;
    measurement: "measured" | "estimated" | "unknown";
    actualBalanceCu: number | null;
    balanceSource: string;
    autoStopTriggered: string | null;
  };
}

export interface CloudControlJob {
  id: string;
  action: string;
  state: "starting" | "running" | "completed" | "error";
  startedAt: string;
  finishedAt: string | null;
  exitCode: number | null;
  output: string;
}

function apiBase(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:4174/api/cloud-control";
  const { hostname, port, origin } = window.location;
  if (hostname.toLowerCase().endsWith(".ts.net") || port === "4174") return `${origin}/api/cloud-control`;
  const localHost = hostname === "localhost" ? "localhost" : "127.0.0.1";
  return `http://${localHost}:4174/api/cloud-control`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof data?.error === "string" ? data.error : `Cloud Control HTTP ${response.status}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return data as T;
}

export function getCloudControlStatus(): Promise<CloudControlSnapshot> {
  return request("/status");
}

export function saveCloudControlBudget(budget: { sessionLimitCu: number; monthlyLimitCu: number; sessionMaxMinutes: number; autoStopOnLimit: boolean }): Promise<{ ok: boolean; budget: typeof budget; workerUpdate: string }> {
  return request("/budget", { method: "POST", body: JSON.stringify(budget) });
}

export function pairCloudControl(code: string): Promise<{ ok: boolean; expiresInSec: number }> {
  return request("/pair", { method: "POST", body: JSON.stringify({ code }) });
}

export function submitCloudControlAction(action: string, details: Record<string, unknown> = {}): Promise<{ id: string; action: string; state: string }> {
  return request("/actions", { method: "POST", body: JSON.stringify({ action, ...details }) });
}

export function getCloudControlJob(id: string): Promise<CloudControlJob> {
  return request(`/jobs/${encodeURIComponent(id)}`);
}

export function logoutCloudControl(): Promise<{ ok: boolean }> {
  return request("/logout", { method: "POST", body: "{}" });
}

export async function downloadCloudColabNotebook(): Promise<Blob> {
  const response = await fetch(`${apiBase()}/notebook`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data?.error === "string" ? data.error : `Cloud Control HTTP ${response.status}`);
  }
  return response.blob();
}
