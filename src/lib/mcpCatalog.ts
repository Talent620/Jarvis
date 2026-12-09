// === JARVIS Specialized MCP Catalog (zero transport duplication — wraps McpStdioBridge) ===
// Chrome 79 / ES2019 safe.
import { isDesktop } from "./desktop";
import { McpStdioBridge, type StdioMcpTransport, validateStdioConfig } from "./mcpBridge";
import type { McpServerConfig } from "./mcp";
import type { ToolDef } from "./tools";

export type McpCatalogServerId = "jarvis-desktop" | "playwright";
export type McpServerRuntimeStatus = "disconnected" | "connecting" | "connected" | "error" | "desktop_only";

export interface McpCatalogPreset {
  id: McpCatalogServerId;
  title: string;
  category: "desktop" | "browser";
  description: string;
  config: McpServerConfig;
}

export interface McpCatalogServerState {
  id: McpCatalogServerId;
  title: string;
  category: "desktop" | "browser";
  description: string;
  status: McpServerRuntimeStatus;
  toolsCount: number;
  toolNames: string[];
  lastError: string;
  lastCheckedAt: number | null;
}

export interface McpCatalogSnapshot {
  servers: McpCatalogServerState[];
  desktopAvailable: boolean;
}

export const MCP_CATALOG_PRESETS: McpCatalogPreset[] = [
  {
    id: "jarvis-desktop",
    title: "Local Desktop MCP",
    category: "desktop",
    description: "Ekran, okna, AT-SPI2, pliki $HOME, schowek, tmux oraz pełny kontekst systemu Ubuntu.",
    config: {
      name: "jarvis-desktop",
      command: "node",
      args: ["scripts/laptop-mcp-server.mjs"],
      cwd: ".",
      enabled: true,
    },
  },
  {
    id: "playwright",
    title: "Playwright Browser MCP",
    category: "browser",
    description: "Samodzielna obsługa stron WWW, formularzy, nawigacji, kart i pobierania plików przez Playwright.",
    config: {
      name: "playwright",
      command: "npx",
      args: ["@playwright/mcp@latest"],
      cwd: ".",
      enabled: true,
    },
  },
];

let runtimeStates: Record<string, McpCatalogServerState> = {};
const listeners = new Set<(snap: McpCatalogSnapshot) => void>();
let bridgeOverride: McpStdioBridge | null = null;

function initStatesIfEmpty(): void {
  const desktopReady = isDesktop();
  for (const p of MCP_CATALOG_PRESETS) {
    if (!runtimeStates[p.id]) {
      runtimeStates[p.id] = {
        id: p.id,
        title: p.title,
        category: p.category,
        description: p.description,
        status: desktopReady ? "disconnected" : "desktop_only",
        toolsCount: 0,
        toolNames: [],
        lastError: "",
        lastCheckedAt: null,
      };
    }
  }
}

function getBridge(): McpStdioBridge {
  return bridgeOverride || new McpStdioBridge();
}

export function setMcpCatalogTransportForTests(transport: StdioMcpTransport | null): void {
  bridgeOverride = transport ? new McpStdioBridge(transport) : null;
  runtimeStates = {};
  initStatesIfEmpty();
  emit();
}

export function getMcpCatalogState(): McpCatalogSnapshot {
  initStatesIfEmpty();
  const desktopReady = isDesktop();
  return {
    desktopAvailable: desktopReady,
    servers: MCP_CATALOG_PRESETS.map((p) => {
      const s = runtimeStates[p.id];
      return {
        ...s,
        toolNames: s.toolNames.slice(),
      };
    }),
  };
}

function emit(): void {
  const snap = getMcpCatalogState();
  for (const cb of listeners) {
    try {
      cb(snap);
    } catch {
      /* ignore listener errors */
    }
  }
}

export function subscribeMcpCatalog(cb: (snap: McpCatalogSnapshot) => void): () => void {
  listeners.add(cb);
  cb(getMcpCatalogState());
  return () => {
    listeners.delete(cb);
  };
}

export async function connectCatalogPreset(
  presetId: McpCatalogServerId,
  opts: { register?: boolean } = {},
): Promise<{ ok: boolean; tools: ToolDef[]; error?: string }> {
  initStatesIfEmpty();
  const preset = MCP_CATALOG_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return { ok: false, tools: [], error: `Nieznany serwer MCP: ${String(presetId)}` };
  }

  // Walidacja zgodna z kontraktem stdio zanim cokolwiek wyślemy.
  validateStdioConfig(preset.config);

  runtimeStates[preset.id] = {
    ...runtimeStates[preset.id],
    status: "connecting",
    lastError: "",
  };
  emit();

  if (!isDesktop() && !bridgeOverride) {
    const err = "Serwery MCP stdio wymagają uruchomionej aplikacji desktopowej Electron na Ubuntu/Windows.";
    runtimeStates[preset.id] = {
      ...runtimeStates[preset.id],
      status: "desktop_only",
      lastError: err,
      lastCheckedAt: Date.now(),
    };
    emit();
    return { ok: false, tools: [], error: err };
  }

  const bridge = getBridge();
  const res = await bridge.connectServer(preset.config, { register: opts.register !== false });
  if (res.ok) {
    runtimeStates[preset.id] = {
      ...runtimeStates[preset.id],
      status: "connected",
      toolsCount: res.tools.length,
      toolNames: res.tools.map((t) => t.name),
      lastError: "",
      lastCheckedAt: Date.now(),
    };
    emit();
    return res;
  }

  const errMsg = res.error || "Nie udało się połączyć z serwerem MCP.";
  runtimeStates[preset.id] = {
    ...runtimeStates[preset.id],
    status: "error",
    toolsCount: 0,
    toolNames: [],
    lastError: errMsg,
    lastCheckedAt: Date.now(),
  };
  emit();
  return res;
}

export async function disconnectCatalogPreset(presetId: McpCatalogServerId): Promise<{ ok: boolean }> {
  initStatesIfEmpty();
  const preset = MCP_CATALOG_PRESETS.find((p) => p.id === presetId);
  if (!preset) return { ok: false };
  const bridge = getBridge();
  const ok = await bridge.disconnect(preset.config.name);
  runtimeStates[preset.id] = {
    ...runtimeStates[preset.id],
    status: isDesktop() || bridgeOverride ? "disconnected" : "desktop_only",
    toolsCount: 0,
    toolNames: [],
    lastError: "",
    lastCheckedAt: Date.now(),
  };
  emit();
  return { ok };
}

/** Zwraca wyłącznie aktywne serwery i narzędzia, aby orkiestrator nigdy nie proponował martwego serwera MCP. */
export function getAvailableMcpCapabilities(): Array<{
  id: McpCatalogServerId;
  title: string;
  category: "desktop" | "browser";
  toolNames: string[];
}> {
  const snap = getMcpCatalogState();
  return snap.servers
    .filter((s) => s.status === "connected" && s.toolsCount > 0)
    .map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      toolNames: s.toolNames,
    }));
}
