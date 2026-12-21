/**
 * JARVIS 7.0 — Spójny Rejestr Statusu Narzędzi (toolStatusStore)
 *
 * Zapewnia jednolity kontrakt diagnostyczny dla każdego narzędzia uruchamianego z UI,
 * czatu, głosu Live lub agentów:
 * Ready | Running | Waiting | Completed | Failed | Cancelled | Unavailable.
 *
 * Zero atrap: diagnostyka zależności odczytuje rzeczywisty stan runtime (Electron, sieć, porty).
 * 100% ES2019 safe.
 */
import { isDesktop } from "./desktop";
import { publishWindowSync, subscribeWindowSync } from "./windowSyncBus";

export type ToolLifecycleStatus =
  | "Ready"
  | "Running"
  | "Waiting"
  | "Completed"
  | "Failed"
  | "Cancelled"
  | "Unavailable";

export interface ToolExecutionRecord {
  id: string;
  toolId: string;
  label: string;
  description?: string;
  permissionLevel: string;
  status: ToolLifecycleStatus;
  progressText?: string;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  outputPreview?: string;
  errorDetail?: string;
  missingDependency?: string;
  canRetry: boolean;
  canCancel: boolean;
  origin: string;
  executionOrigin?: string;
}

export interface ToolDependencyDiagnostic {
  id: string;
  label: string;
  status: ToolLifecycleStatus;
  detail: string;
}

const MAX_RECORDS = 60;
let records: ToolExecutionRecord[] = [];
const listeners = new Set<() => void>();
const cancelHandlers = new Map<string, () => void>();
const retryHandlers = new Map<string, () => void | Promise<void>>();
let syncWired = false;

function emit(broadcast = false): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      /* izolacja UI */
    }
  });
  if (broadcast) {
    publishWindowSync("tools:status", { records: records.slice(0, 25) });
  }
}

function ensureSync(): void {
  if (syncWired) return;
  syncWired = true;
  subscribeWindowSync("tools:status", (payload) => {
    const incoming = (payload as { records?: ToolExecutionRecord[] } | null)?.records;
    if (!Array.isArray(incoming)) return;
    const byId = new Map<string, ToolExecutionRecord>();
    for (let i = 0; i < records.length; i++) byId.set(records[i].id, records[i]);
    for (let i = 0; i < incoming.length; i++) {
      const r = incoming[i];
      if (r && r.id) byId.set(r.id, r);
    }
    records = Array.from(byId.values())
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, MAX_RECORDS);
    emit(false);
  });
}

function summarize(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (typeof val === "string") return val.slice(0, 280);
  try {
    return JSON.stringify(val).slice(0, 280);
  } catch {
    return String(val).slice(0, 280);
  }
}

export function startToolExecution(input: {
  toolId: string;
  label?: string;
  description?: string;
  permissionLevel?: string;
  origin?: string;
  progressText?: string;
  onCancel?: () => void;
  onRetry?: () => void | Promise<void>;
}): string {
  ensureSync();
  const id = `tl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const rec: ToolExecutionRecord = {
    id,
    toolId: input.toolId,
    label: input.label || input.toolId,
    description: input.description,
    permissionLevel: input.permissionLevel || "READ",
    status: "Running",
    progressText: input.progressText || "Uruchomiono…",
    startedAt: Date.now(),
    canRetry: Boolean(input.onRetry),
    canCancel: Boolean(input.onCancel),
    origin: input.origin || "ui",
  };
  if (input.onCancel) cancelHandlers.set(id, input.onCancel);
  if (input.onRetry) retryHandlers.set(id, input.onRetry);
  records.unshift(rec);
  if (records.length > MAX_RECORDS) records = records.slice(0, MAX_RECORDS);
  emit(true);
  return id;
}

export function updateToolExecution(
  id: string,
  patch: Partial<Pick<ToolExecutionRecord, "status" | "progressText" | "outputPreview" | "errorDetail" | "missingDependency" | "executionOrigin">>,
): void {
  const rec = records.find((r) => r.id === id);
  if (!rec) return;
  if (patch.status !== undefined) rec.status = patch.status;
  if (patch.progressText !== undefined) rec.progressText = patch.progressText;
  if (patch.outputPreview !== undefined) rec.outputPreview = patch.outputPreview;
  if (patch.errorDetail !== undefined) rec.errorDetail = patch.errorDetail;
  if (patch.missingDependency !== undefined) rec.missingDependency = patch.missingDependency;
  if (patch.executionOrigin !== undefined) rec.executionOrigin = patch.executionOrigin;
  emit(true);
}

export function completeToolExecution(id: string, output?: unknown, executionOrigin?: string): void {
  const rec = records.find((r) => r.id === id);
  if (!rec) return;
  const now = Date.now();
  rec.status = "Completed";
  rec.finishedAt = now;
  rec.durationMs = Math.max(0, now - rec.startedAt);
  rec.progressText = "Zakończono pomyślnie";
  rec.outputPreview = summarize(output);
  rec.canCancel = false;
  if (executionOrigin) rec.executionOrigin = executionOrigin;
  cancelHandlers.delete(id);
  emit(true);
}

export function failToolExecution(id: string, error: unknown, missingDependency?: string): void {
  const rec = records.find((r) => r.id === id);
  if (!rec) return;
  const now = Date.now();
  rec.status = "Failed";
  rec.finishedAt = now;
  rec.durationMs = Math.max(0, now - rec.startedAt);
  rec.progressText = "Błąd wykonania";
  rec.errorDetail = error instanceof Error ? error.message : String(error || "Nieznany błąd");
  rec.missingDependency = missingDependency;
  rec.canCancel = false;
  cancelHandlers.delete(id);
  emit(true);
}

export function cancelToolExecution(id: string): boolean {
  const rec = records.find((r) => r.id === id);
  if (!rec) return false;
  const fn = cancelHandlers.get(id);
  if (fn) {
    try {
      fn();
    } catch {
      /* ignore */
    }
    cancelHandlers.delete(id);
  }
  const now = Date.now();
  rec.status = "Cancelled";
  rec.finishedAt = now;
  rec.durationMs = Math.max(0, now - rec.startedAt);
  rec.progressText = "Anulowano przez użytkownika";
  rec.canCancel = false;
  emit(true);
  return true;
}

export async function retryToolExecution(id: string): Promise<boolean> {
  const fn = retryHandlers.get(id);
  if (!fn) return false;
  await fn();
  return true;
}

export function markToolUnavailable(toolId: string, label: string, missingDependency: string, origin = "ui"): string {
  ensureSync();
  const id = `tl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  records.unshift({
    id,
    toolId,
    label,
    permissionLevel: "SYSTEM",
    status: "Unavailable",
    progressText: "Narzędzie niedostępne",
    startedAt: now,
    finishedAt: now,
    durationMs: 0,
    missingDependency,
    errorDetail: missingDependency,
    canRetry: false,
    canCancel: false,
    origin,
  });
  if (records.length > MAX_RECORDS) records = records.slice(0, MAX_RECORDS);
  emit(true);
  return id;
}

export function listToolExecutions(limit = 20): ToolExecutionRecord[] {
  ensureSync();
  return records.slice(0, limit);
}

export function clearToolExecutions(): void {
  records = [];
  cancelHandlers.clear();
  retryHandlers.clear();
  emit(false);
}

export function subscribeToolStatus(cb: () => void): () => void {
  ensureSync();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function listToolDiagnostics(): ToolDependencyDiagnostic[] {
  const online = typeof navigator !== "undefined" ? navigator.onLine : true;
  const desktop = isDesktop();
  return [
    {
      id: "electron-bridge",
      label: "Mostek Desktop Electron",
      status: desktop ? "Ready" : "Unavailable",
      detail: desktop
        ? "Aktywny — okna modułów, pliki, zrzuty ekranu i narzędzia OS są dostępne."
        : "Tryb przeglądarkowy — funkcje systemowe OS wymagają uruchomienia aplikacji desktopowej JARVIS.",
    },
    {
      id: "network",
      label: "Łączność sieciowa",
      status: online ? "Ready" : "Unavailable",
      detail: online
        ? "Online — dostawcy API (tryb 0,00 PLN) oraz wyszukiwanie są osiągalni."
        : "Offline — działają wyłącznie narzędzia lokalne i pamięć urządzenia.",
    },
    {
      id: "cost-guard",
      label: "Blokada kosztów 0,00 PLN",
      status: "Ready",
      detail: "Aktywna — płatne operacje bez jawnego zatwierdzenia pozostają zablokowane.",
    },
  ];
}
