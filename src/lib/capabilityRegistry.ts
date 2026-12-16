// === JARVIS Unified Capability Registry & Central Tool Orchestrator ===
// Łączy wszystkie istniejące podsystemy JARVIS-a w jedno źródło prawdy o gotowości,
// weryfikuje realne delty stanu przed/po akcji (Snapshot Delta Verifier) oraz izoluje błędy kanału ADB.
// Chrome 79 / ES2019 safe — bez /u, bez lookbehind, bez \p{...}, bez .replaceAll / .at.

import { attempted, confirmed, failed, type ActionOutcome } from "./actionOutcome";
import { captureUnifiedContextSnapshot, type UnifiedContextSnapshot } from "./contextEngine";
import { desktop, isDesktop } from "./desktop";
import { classifyDesktopError } from "./desktopExecutionContract";
import { getMcpCatalogState } from "./mcpCatalog";
import { missionManager } from "./missionManager";
import { automationReady } from "./n8n";
import { store } from "./store";
import { looksLikeFailedToolOutput } from "./taskCheckpointLedger";

export type CapabilityId =
  | "vision_context"
  | "window_workspace"
  | "input_pilot"
  | "terminal_tmux"
  | "files_downloads"
  | "smart_clipboard"
  | "browser_web"
  | "ai_brains"
  | "missions_workflows"
  | "smart_guardian"
  | "n8n_automation"
  | "mcp_servers";

export type CapabilityStatus = "READY" | "DEGRADED" | "PERMISSION_REQUIRED" | "UNAVAILABLE";

export interface CapabilityItem {
  id: CapabilityId;
  label: string;
  channel: "desktop-local" | "cloud-api" | "hybrid";
  status: CapabilityStatus;
  backend: string;
  detail: string;
  fixHint?: string;
  tools: string[];
}

export interface CapabilityRegistryReport {
  capturedAt: number;
  platform: string;
  session: string;
  adbIsolated: boolean;
  readyCount: number;
  totalCount: number;
  capabilities: CapabilityItem[];
  byId: Record<CapabilityId, CapabilityItem>;
  summary: string;
}

export interface DesktopStateDelta {
  changed: boolean;
  verifiedExpectation: boolean;
  windowsDelta: number;
  activeWindowChanged: boolean;
  workspaceChanged: boolean;
  tmuxDelta: number;
  audioChanged: boolean;
  diffs: string[];
  summary: string;
}

function hasAnyCloudBrain(): boolean {
  const keys = store.settings.keys || {};
  return Boolean(
    keys.gemini?.trim() ||
    keys.anthropic?.trim() ||
    keys.openai?.trim() ||
    keys.openrouter?.trim() ||
    keys.groq?.trim() ||
    store.settings.modalUrl?.trim(),
  );
}

/**
 * Zbiera i ocenia rzeczywistą gotowość wszystkich 12 podsystemów JARVIS-a bez zgadywania.
 * Błędy kanału Android ADB są jawnie izolowane i nigdy nie blokują lokalnego pulpitu Linux/Ubuntu.
 */
export async function evaluateCapabilitiesSnapshot(
  existingCtx?: UnifiedContextSnapshot,
): Promise<CapabilityRegistryReport> {
  const ctx = existingCtx || (await captureUnifiedContextSnapshot());
  const d = desktop();
  const desk = isDesktop() || ctx.platform === "linux" || ctx.platform === "win32" || Boolean(d?.contextSnapshot);
  const mcpSnap = getMcpCatalogState();
  const connectedMcp = mcpSnap.servers.filter((s) => s.status === "connected");
  const isWayland = ctx.session.toLowerCase().includes("wayland");
  const activeMissions = missionManager.list().filter((m) => m.status === "running" || m.status === "paused" || m.status === "waiting_approval");

  const visionStatus: CapabilityStatus = !desk
    ? "UNAVAILABLE"
    : isWayland && ctx.xdgPortal !== "available"
      ? "PERMISSION_REQUIRED"
      : "READY";

  const winStatus: CapabilityStatus = !desk
    ? "UNAVAILABLE"
    : isWayland && ctx.gnomeBridge !== "available" && ctx.windowsCount === 0
      ? "DEGRADED"
      : "READY";

  const pilotStatus: CapabilityStatus = !desk
    ? "UNAVAILABLE"
    : isWayland && ctx.gnomeBridge !== "available"
      ? "DEGRADED"
      : "READY";

  const tmuxStatus: CapabilityStatus = !desk
    ? "UNAVAILABLE"
    : ctx.tmuxAvailable
      ? "READY"
      : "DEGRADED";

  const aiReady = ctx.ollama.status === "online" || hasAnyCloudBrain();
  const aiStatus: CapabilityStatus = aiReady ? "READY" : "DEGRADED";

  const browserStatus: CapabilityStatus = ctx.browser.connected
    ? "READY"
    : connectedMcp.some((s) => s.id === "playwright")
      ? "READY"
      : desk
        ? "DEGRADED"
        : "DEGRADED";

  const n8nMcpConn = connectedMcp.some((s) => s.id === "n8n-mcp");
  const n8nStatus: CapabilityStatus = automationReady() || n8nMcpConn ? "READY" : "DEGRADED";

  const items: CapabilityItem[] = [
    {
      id: "vision_context",
      label: "Widzenie ekranu & Context Engine",
      channel: "desktop-local",
      status: visionStatus,
      backend: isWayland ? `Wayland (${ctx.xdgPortal})` : ctx.session,
      detail:
        visionStatus === "READY"
          ? `Sesja ${ctx.session}, ${ctx.monitorCount} monitor(y), kursor i zrzuty ekranu gotowe.`
          : visionStatus === "PERMISSION_REQUIRED"
            ? "Na Waylandzie zaakceptuj systemowe okno XDG Desktop Portal ScreenCast."
            : "Wymaga aplikacji desktopowej Electron na Ubuntu/Windows.",
      fixHint: visionStatus === "PERMISSION_REQUIRED" ? "Kliknij „Podgląd pulpitu” i zaakceptuj okno ScreenCast." : undefined,
      tools: ["desktop_context_snapshot", "desktop_screen_inspect", "desktop_ocr", "desktop_visual_locate", "desktop_foveated_inspect", "desktop_ui_tree", "desktop_display"],
    },
    {
      id: "window_workspace",
      label: "Okna, monitory i pulpity",
      channel: "desktop-local",
      status: winStatus,
      backend: isWayland ? `GNOME Bridge (${ctx.gnomeBridge})` : ctx.session,
      detail: `${ctx.windowsCount} otwartych okien, aktywne: ${ctx.activeWindow?.title || "brak"}.`,
      fixHint: winStatus === "DEGRADED" ? "Zainstaluj mostek JARVIS GNOME Bridge: ./scripts/jarvis-ubuntu-doctor.sh --fix" : undefined,
      tools: ["desktop_windows_list", "desktop_window_focus", "desktop_window_manage", "desktop_window_layout", "desktop_monitors_list"],
    },
    {
      id: "input_pilot",
      label: "OMNI-PILOT (mysz i klawiatura)",
      channel: "desktop-local",
      status: pilotStatus,
      backend: isWayland ? "ydotool / Wayland Portal" : "xdotool / X11",
      detail:
        pilotStatus === "READY"
          ? "Sterowanie kursorem, kliknięcia i polski tekst UTF-8 gotowe."
          : pilotStatus === "DEGRADED"
            ? "Podstawowe skróty działają, dla pełnego Waylanda sprawdź OMNI-PILOT i GNOME Bridge."
            : "Dostępne tylko w aplikacji desktopowej.",
      tools: ["desktop_cursor_move", "desktop_mouse_action", "desktop_scroll", "desktop_drag", "desktop_type", "desktop_hotkey", "desktop_omni_task"],
    },
    {
      id: "terminal_tmux",
      label: "Trwały terminal (tmux) + weryfikacja exit code",
      channel: "desktop-local",
      status: tmuxStatus,
      backend: ctx.tmuxAvailable ? `tmux (${ctx.terminalSessions.length} sesji)` : "tmux brak",
      detail: ctx.tmuxAvailable
        ? `Gotowy do uruchamiania i weryfikacji komend w tle (${ctx.terminalSessions.length} aktywnych sesji).`
        : "Brak binarki tmux w systemie (polecenia wyślą jasny status UNAVAILABLE).",
      fixHint: tmuxStatus === "DEGRADED" ? "sudo apt install tmux" : undefined,
      tools: ["desktop_tmux_read", "desktop_tmux_exec"],
    },
    {
      id: "files_downloads",
      label: "Pliki $HOME i Smart Pobrane",
      channel: "desktop-local",
      status: desk ? "READY" : "UNAVAILABLE",
      backend: "linux-files / XDG",
      detail: desk ? "Bezpieczny odczyt $HOME (blokada sekretów i ucieczki symlinków)." : "Wymaga aplikacji desktopowej.",
      tools: ["desktop_files_list", "desktop_files_search", "desktop_files_read", "desktop_files_write", "desktop_files_manage"],
    },
    {
      id: "smart_clipboard",
      label: "Smart Clipboard Copilot",
      channel: "desktop-local",
      status: desk ? "READY" : "UNAVAILABLE",
      backend: isWayland ? "wl-clipboard / Electron" : "xclip / Electron",
      detail: desk ? "Odczyt z automatyczną redakcją sekretów + analiza kontekstu schowka." : "Wymaga aplikacji desktopowej.",
      tools: ["desktop_clipboard_read", "desktop_clipboard_write", "operator_clipboard_copilot"],
    },
    {
      id: "browser_web",
      label: "Przeglądarka, Research i odczyt stron",
      channel: "hybrid",
      status: browserStatus,
      backend: ctx.browser.connected
        ? "BrowserBridge :47823"
        : connectedMcp.some((s) => s.id === "playwright")
          ? "Playwright MCP"
          : "Search + SSRF-safe public-page",
      detail: ctx.browser.connected
        ? `Połączona karta: ${ctx.browser.activeTitle || ctx.browser.activeUrl || "aktywna"}`
        : "Wyszukiwarka web + bezpieczny odczyt publicznych stron bez wykonywania skryptów.",
      tools: ["web_research", "operator_research_report", "system_browser_read_public", "desktop_open", "browser_status", "browser_tabs_list", "browser_gemini_status", "browser_tab_switch", "browser_tab_open"],
    },
    {
      id: "ai_brains",
      label: "Mózgi AI (Gemini Live, Ollama, Dual Cortex)",
      channel: "cloud-api",
      status: aiStatus,
      backend: `${store.settings.provider || "auto"} · Ollama ${ctx.ollama.status} (${ctx.ollama.modelsCount})`,
      detail:
        aiStatus === "READY"
          ? `Aktywny dostawca: ${store.settings.provider || "auto"}${ctx.ollama.status === "online" ? ", Ollama online" : ""}.`
          : "Brak aktywnych kluczy API lub lokalnej Ollama.",
      tools: ["get_jarvis_status", "jarvis_delegate_task", "expert_council"],
    },
    {
      id: "missions_workflows",
      label: "MissionManager + Teach Jarvis",
      channel: "desktop-local",
      status: "READY",
      backend: "Mission DAG + WorkflowRecorder",
      detail: `${activeMissions.length} aktywnych/wstrzymanych misji · kontrola PAUZA/STOP/KONTYNUUJ i ResultVerifier.`,
      tools: ["mission_create", "mission_list", "mission_control", "workflow_recorder", "operator_one_command_mission"],
    },
    {
      id: "smart_guardian",
      label: "Smart Guardian & Self-Repair",
      channel: "desktop-local",
      status: "READY",
      backend: `EventEngine + ErrorDoctor + ${ctx.jarvisAgent}`,
      detail: `Agent :3230 ${ctx.jarvisAgent}, wolne miejsce: ${ctx.diskFreePercent !== null ? `${ctx.diskFreePercent}%` : "?"}.`,
      tools: ["desktop_events_status", "desktop_diagnose", "hardware_health", "audio_switch", "desktop_processes", "desktop_network", "desktop_command", "operator_smart_guardian", "operator_self_repair"],
    },
    {
      id: "n8n_automation",
      label: "Automatyzacje n8n + MCP",
      channel: "hybrid",
      status: n8nStatus,
      backend: automationReady() ? "Webhook n8n aktywny" : n8nMcpConn ? "n8n-mcp połączony" : "Tryb offline (węzły n8n)",
      detail: automationReady()
        ? "Skonfigurowany webhook n8n — gotowe wyzwalacze i n8n-mcp."
        : "Dodaj webhook w Ustawieniach → n8n lub połącz n8n-mcp z katalogu MCP.",
      tools: ["run_automation", "desktop_mcp_catalog"],
    },
    {
      id: "mcp_servers",
      label: "Ekosystem MCP (przypięte wersje)",
      channel: "desktop-local",
      status: !desk ? "UNAVAILABLE" : connectedMcp.length > 0 ? "READY" : "DEGRADED",
      backend: `${connectedMcp.length}/${mcpSnap.servers.length} połączonych`,
      detail: connectedMcp.length > 0
        ? `Aktywne: ${connectedMcp.map((s) => `${s.id} (${s.toolsCount})`).join(", ")}`
        : "Gotowe przypięte serwery: jarvis-desktop, playwright@0.0.86, sequential-thinking@2.2.1, context7@4.9.8, n8n-mcp@2.106.0.",
      tools: ["desktop_mcp_catalog"],
    },
  ];

  const byId = {} as Record<CapabilityId, CapabilityItem>;
  for (const item of items) byId[item.id] = item;
  const readyCount = items.filter((i) => i.status === "READY").length;

  return {
    capturedAt: ctx.capturedAt,
    platform: ctx.platform,
    session: ctx.session,
    adbIsolated: true,
    readyCount,
    totalCount: items.length,
    capabilities: items,
    byId,
    summary: `Capability Registry: ${readyCount}/${items.length} podsystemów READY (${ctx.platform} / ${ctx.session}, ADB odizolowany).`,
  };
}

/**
 * Snapshot Time-Machine Verifier: porównuje realny stan systemu przed i po wykonaniu operacji,
 * zapobiegając fałszywym deklaracjom sukcesu (np. przełączenie okna, uruchomienie programu, sesja tmux).
 */
export function verifyDesktopStateDelta(
  before: UnifiedContextSnapshot,
  after: UnifiedContextSnapshot,
  expected: {
    windowQuery?: string;
    workspace?: number;
    tmuxSession?: string;
    volumeChanged?: boolean;
  } = {},
): DesktopStateDelta {
  const diffs: string[] = [];
  const windowsDelta = (after.windowsCount || 0) - (before.windowsCount || 0);
  if (windowsDelta !== 0) diffs.push(`okna ${before.windowsCount} -> ${after.windowsCount}`);

  const beforeWin = before.activeWindow?.title || "";
  const afterWin = after.activeWindow?.title || "";
  const activeWindowChanged = beforeWin !== afterWin;
  if (activeWindowChanged) diffs.push(`aktywne okno: "${beforeWin || "brak"}" -> "${afterWin || "brak"}"`);

  const workspaceChanged = before.activeWorkspace !== after.activeWorkspace;
  if (workspaceChanged) diffs.push(`pulpit ${before.activeWorkspace ?? "?"} -> ${after.activeWorkspace ?? "?"}`);

  const tmuxDelta = after.terminalSessions.length - before.terminalSessions.length;
  if (tmuxDelta !== 0) diffs.push(`sesje tmux ${before.terminalSessions.length} -> ${after.terminalSessions.length}`);

  const audioChanged =
    before.audio.percent !== after.audio.percent || before.audio.muted !== after.audio.muted;
  if (audioChanged) {
    diffs.push(`audio ${before.audio.percent ?? "?"}% -> ${after.audio.percent ?? "?"}%`);
  }

  let verifiedExpectation = diffs.length > 0;
  if (expected.windowQuery) {
    const q = expected.windowQuery.toLowerCase();
    verifiedExpectation = afterWin.toLowerCase().includes(q) || windowsDelta > 0;
  } else if (typeof expected.workspace === "number") {
    verifiedExpectation = after.activeWorkspace === expected.workspace;
  } else if (expected.tmuxSession) {
    verifiedExpectation = after.terminalSessions.some((s) => s.name === expected.tmuxSession);
  } else if (expected.volumeChanged) {
    verifiedExpectation = audioChanged;
  }

  const changed = diffs.length > 0;
  const summary = changed
    ? `Wykryte zmiany stanu: ${diffs.join("; ")}.`
    : "Brak mierzalnej zmiany stanu pulpitu między zrzutem przed i po akcji.";

  return {
    changed,
    verifiedExpectation,
    windowsDelta,
    activeWindowChanged,
    workspaceChanged,
    tmuxDelta,
    audioChanged,
    diffs,
    summary,
  };
}

/**
 * Central Tool Orchestrator: sprawdza wymagane możliwości przed wywołaniem, uruchamia narzędzie
 * i waliduje rzeczywisty rezultat przez kontrakt wynikowy + Snapshot Delta.
 */
export async function orchestrateVerifiedAction(params: {
  capabilityId: CapabilityId;
  toolName: string;
  args?: Record<string, unknown>;
  captureDelta?: boolean;
  expectedDelta?: { windowQuery?: string; workspace?: number; tmuxSession?: string; volumeChanged?: boolean };
  executor?: (tool: string, args: Record<string, unknown>) => Promise<string>;
}): Promise<{
  outcome: ActionOutcome;
  output: string;
  capability: CapabilityItem;
  delta?: DesktopStateDelta;
}> {
  const report = await evaluateCapabilitiesSnapshot();
  const cap = report.byId[params.capabilityId];
  if (cap.status === "UNAVAILABLE") {
    const msg = `[UNAVAILABLE][${cap.channel}] Podsystem „${cap.label}” jest niedostępny: ${cap.detail}`;
    return { outcome: failed(msg, params.toolName), output: msg, capability: cap };
  }

  const beforeCtx = params.captureDelta ? await captureUnifiedContextSnapshot() : null;
  let execFn = params.executor;
  if (!execFn) {
    const mod = await import("./tools");
    execFn = (t, a) => mod.runTool(t, a);
  }

  let output = "";
  try {
    output = String(await execFn(params.toolName, params.args || {}));
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    const msg = `[FAILED][${cap.channel}] ${err}`;
    return { outcome: failed(msg, params.toolName), output: msg, capability: cap };
  }

  const afterCtx = beforeCtx ? await captureUnifiedContextSnapshot() : null;
  const delta = beforeCtx && afterCtx ? verifyDesktopStateDelta(beforeCtx, afterCtx, params.expectedDelta) : undefined;
  const trimmed = output.trim();

  if (/^\[(?:FAILED|UNAVAILABLE|PERMISSION_REQUIRED)\]/i.test(trimmed) || looksLikeFailedToolOutput(trimmed)) {
    const cls = classifyDesktopError(trimmed);
    return { outcome: failed(trimmed || cls.reason, params.toolName), output: trimmed, capability: cap, delta };
  }
  if (/^\[UNVERIFIED\]/i.test(trimmed) || (delta && params.expectedDelta && !delta.verifiedExpectation)) {
    return {
      outcome: attempted(params.toolName, delta ? `${trimmed} | ${delta.summary}` : trimmed),
      output: delta ? `${trimmed}\n[DELTA] ${delta.summary}` : trimmed,
      capability: cap,
      delta,
    };
  }

  return {
    outcome: confirmed({ source: params.toolName, message: (trimmed || "OK").slice(0, 160) }),
    output: delta ? `${trimmed}\n[DELTA] ${delta.summary}` : trimmed,
    capability: cap,
    delta,
  };
}
