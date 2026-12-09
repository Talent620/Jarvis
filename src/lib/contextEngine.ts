// === JARVIS Live Context Engine (situational awareness $0, Chrome 79 / ES2019 safe) ===
import { desktop } from "./desktop";
import { getTaskCheckpointLedgerSnapshot } from "./taskCheckpointLedger";
import { getMcpCatalogState } from "./mcpCatalog";
import { missionManager } from "./missionManager";
import { getWorkflowRecorderState } from "./workflowRecorder";

export interface UnifiedContextSnapshot {
  ok: boolean;
  session: string;
  platform: string;
  activeWindow: { id: string; title: string } | null;
  windowsCount: number;
  monitorCount: number;
  activeWorkspace: number | null;
  workspaceCount: number | null;
  terminalSessions: Array<{ name: string; windows: number; attached: boolean; activityTs: number | null }>;
  tmuxAvailable: boolean;
  audio: { available: boolean; backend: string; percent: number | null; muted: boolean | null };
  browser: { connected: boolean; activeUrl: string | null; activeTitle: string | null };
  ollama: { status: "online" | "offline"; modelsCount: number; activeModels: string[] };
  jarvisAgent: "online" | "offline";
  gnomeBridge: string;
  xdgPortal: string;
  diskFreePercent: number | null;
  activeMissions: Array<{ id: string; title: string; status: string; completedSteps: number; totalSteps: number }>;
  mcpServers: Array<{ id: string; title: string; status: string; toolsCount: number }>;
  lastActionSummary: string;
  recordingWorkflow: { active: boolean; name: string; stepsCount: number } | null;
  capturedAt: number;
}

export async function captureUnifiedContextSnapshot(): Promise<UnifiedContextSnapshot> {
  const d = desktop();
  let host: Record<string, unknown> | null = null;
  if (d?.contextSnapshot) {
    try {
      host = (await d.contextSnapshot()) as unknown as Record<string, unknown>;
    } catch {
      host = null;
    }
  }

  const missions = missionManager
    .list()
    .filter((m) => m.status === "running" || m.status === "paused" || m.status === "waiting_approval" || m.status === "planned")
    .slice(0, 5)
    .map((m) => ({
      id: m.id,
      title: m.title,
      status: m.status,
      completedSteps: m.steps.filter((s) => s.status === "completed").length,
      totalSteps: m.steps.length,
    }));

  const mcpSnap = getMcpCatalogState();
  const mcpServers = mcpSnap.servers.map((s) => ({
    id: s.id,
    title: s.title,
    status: s.status,
    toolsCount: s.toolsCount,
  }));

  let lastActionSummary = "";
  try {
    const ledger = getTaskCheckpointLedgerSnapshot();
    const last = ledger.checkpoints.length ? ledger.checkpoints[ledger.checkpoints.length - 1] : null;
    if (last) {
      lastActionSummary = `${last.toolName} (${last.status}): ${last.resultSummary || ""}`.slice(0, 140);
    }
  } catch {
    lastActionSummary = "";
  }

  const rec = getWorkflowRecorderState();
  const recordingWorkflow = rec.recording
    ? { active: true, name: rec.recording.name, stepsCount: rec.recording.steps.length }
    : null;

  return {
    ok: true,
    session: String(host?.session || (d ? "desktop" : "web/mobile")),
    platform: String(host?.platform || d?.platform || "browser"),
    activeWindow: (host?.activeWindow as UnifiedContextSnapshot["activeWindow"]) || null,
    windowsCount: Number(host?.windowsCount || 0),
    monitorCount: Number(host?.monitorCount || 0),
    activeWorkspace: typeof host?.activeWorkspace === "number" ? host.activeWorkspace : null,
    workspaceCount: typeof host?.workspaceCount === "number" ? host.workspaceCount : null,
    terminalSessions: Array.isArray(host?.terminalSessions)
      ? (host.terminalSessions as UnifiedContextSnapshot["terminalSessions"])
      : [],
    tmuxAvailable: Boolean(host?.tmuxAvailable),
    audio: (host?.audio as UnifiedContextSnapshot["audio"]) || {
      available: false,
      backend: "none",
      percent: null,
      muted: null,
    },
    browser: (host?.browser as UnifiedContextSnapshot["browser"]) || {
      connected: false,
      activeUrl: null,
      activeTitle: null,
    },
    ollama: (host?.ollama as UnifiedContextSnapshot["ollama"]) || {
      status: "offline",
      modelsCount: 0,
      activeModels: [],
    },
    jarvisAgent: host?.jarvisAgent === "online" ? "online" : "offline",
    gnomeBridge: String(host?.gnomeBridge || "unknown"),
    xdgPortal: String(host?.xdgPortal || "unknown"),
    diskFreePercent: typeof host?.diskFreePercent === "number" ? host.diskFreePercent : null,
    activeMissions: missions,
    mcpServers,
    lastActionSummary,
    recordingWorkflow,
    capturedAt: Number(host?.capturedAt || Date.now()),
  };
}

export function formatContextSnapshotForPrompt(snap: UnifiedContextSnapshot): string {
  const lines: string[] = [
    `[KONTEKST SYSTEMU] Sesja: ${snap.session} (${snap.platform}) · Okno aktywne: ${snap.activeWindow?.title || "brak"} · Okna: ${snap.windowsCount} · Monitory: ${snap.monitorCount}${snap.activeWorkspace !== null ? ` · Pulpit: ${snap.activeWorkspace + 1}/${snap.workspaceCount || "?"}` : ""}`,
    `Audio: ${snap.audio.available ? `${snap.audio.backend} ${snap.audio.percent ?? "?"}%${snap.audio.muted ? " [WYCISZONO]" : ""}` : "niedostępne"} · tmux: ${snap.tmuxAvailable ? `${snap.terminalSessions.length} sesji` : "niedostępne"} · Ollama: ${snap.ollama.status} (${snap.ollama.modelsCount} modeli) · Agent :3230: ${snap.jarvisAgent} · Dysk wolne: ${snap.diskFreePercent !== null ? `${snap.diskFreePercent}%` : "?"}`,
    `BrowserBridge: ${snap.browser.connected ? `połączony (${snap.browser.activeUrl || "aktywna karta"})` : "rozłączony"} · GNOME Bridge: ${snap.gnomeBridge} · XDG Portal: ${snap.xdgPortal}`,
  ];
  if (snap.activeMissions.length) {
    lines.push(
      `Aktywne misje (${snap.activeMissions.length}): ${snap.activeMissions.map((m) => `${m.title} [${m.status} ${m.completedSteps}/${m.totalSteps}]`).join("; ")}`,
    );
  }
  if (snap.lastActionSummary) {
    lines.push(`Ostatnia akcja: ${snap.lastActionSummary}`);
  }
  if (snap.recordingWorkflow) {
    lines.push(`Nagrywanie procedury: ${snap.recordingWorkflow.name} (${snap.recordingWorkflow.stepsCount} kroków)`);
  }
  return lines.join("\n");
}
