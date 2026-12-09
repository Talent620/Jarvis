// === JARVIS Specialized MCP Catalog (pinned versions, zero @latest, Zero-Port Health Tester) ===
// Chrome 79 / ES2019 safe — bez /u, bez lookbehind, bez \p{...}, bez .replaceAll / .at.
import { isDesktop } from "./desktop";
import type { McpServerConfig } from "./mcp";
import { McpStdioBridge, type StdioMcpTransport, validateStdioConfig } from "./mcpBridge";
import { store } from "./store";
import type { ToolDef } from "./tools";

export type McpCatalogServerId =
  | "jarvis-desktop"
  | "playwright"
  | "sequential-thinking"
  | "context7"
  | "n8n-mcp";

export type McpServerCategory = "desktop" | "browser" | "reasoning" | "research" | "automation";
export type McpServerRuntimeStatus = "disconnected" | "connecting" | "connected" | "error" | "desktop_only";

export interface McpCatalogPreset {
  id: McpCatalogServerId;
  title: string;
  category: McpServerCategory;
  pinnedVersion: string;
  packageSpec: string;
  license: string;
  securityNotes: string;
  description: string;
  config: McpServerConfig;
}

export interface McpCatalogServerState {
  id: McpCatalogServerId;
  title: string;
  category: McpServerCategory;
  pinnedVersion: string;
  packageSpec: string;
  license: string;
  securityNotes: string;
  description: string;
  status: McpServerRuntimeStatus;
  toolsCount: number;
  toolNames: string[];
  lastError: string;
  lastCheckedAt: number | null;
  lastLatencyMs: number | null;
  schemaValid: boolean | null;
}

export interface McpCatalogSnapshot {
  servers: McpCatalogServerState[];
  desktopAvailable: boolean;
}

export interface OptionalMcpEvaluation {
  id: string;
  packageSpec: string;
  decision: "optional_manual" | "excluded_superseded" | "developer_cli_only";
  license: string;
  rationale: string;
  securityNotes: string;
}

export interface McpHealthProbeResult {
  ok: boolean;
  presetId: McpCatalogServerId;
  pinnedVersion: string;
  latencyMs: number;
  toolsCount: number;
  schemaValid: boolean;
  sampleTools: string[];
  error?: string;
}

export const MCP_CATALOG_PRESETS: McpCatalogPreset[] = [
  {
    id: "jarvis-desktop",
    title: "Local Desktop MCP",
    category: "desktop",
    pinnedVersion: "2.0.0",
    packageSpec: "local:scripts/laptop-mcp-server.mjs",
    license: "MIT",
    securityNotes: "Zero zewnętrznych zależności npm, stdio JSON-RPC, $HOME sandbox, redakcja sekretów, weryfikacja exit code tmux.",
    description: "Ekran, okna, AT-SPI2, pliki $HOME, schowek, tmux exec_verified oraz Context Engine Ubuntu.",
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
    pinnedVersion: "0.0.86",
    packageSpec: "@playwright/mcp@0.0.86",
    license: "Apache-2.0",
    securityNotes: "Oficjalny pakiet Microsoft (przypięty 0.0.86); brak @latest; operacje DOM/ARIA przez accessibility snapshots.",
    description: "Samodzielna obsługa stron WWW, formularzy, nawigacji, kart i pobierania plików przez Playwright.",
    config: {
      name: "playwright",
      command: "npx",
      args: ["--yes", "@playwright/mcp@0.0.86"],
      cwd: ".",
      enabled: true,
    },
  },
  {
    id: "sequential-thinking",
    title: "Sequential Thinking MCP",
    category: "reasoning",
    pinnedVersion: "2.2.1",
    packageSpec: "@modelcontextprotocol/server-sequential-thinking@2.2.1",
    license: "MIT",
    securityNotes: "Oficjalny serwer Anthropic/MCP (przypięty 2.2.1); brak dostępu do sieci i plików — czysty bufor rozumowania.",
    description: "Strukturalne rozbijanie złożonych celów, rewizja hipotez i weryfikacja planów przed uruchomieniem misji.",
    config: {
      name: "sequential-thinking",
      command: "npx",
      args: ["--yes", "@modelcontextprotocol/server-sequential-thinking@2.2.1"],
      cwd: ".",
      enabled: true,
    },
  },
  {
    id: "context7",
    title: "Context7 Docs MCP",
    category: "research",
    pinnedVersion: "4.9.8",
    packageSpec: "@upstash/context7-mcp@4.9.8",
    license: "MIT",
    securityNotes: "Upstash Context7 (przypięty 4.9.8); bezpłatna dokumentacja bibliotek bez klucza API; wynik oznaczany jako untrusted web.",
    description: "Aktualna dokumentacja bibliotek i API wprost do Research Mode oraz Self-Repair bez zgadywania wersji.",
    config: {
      name: "context7",
      command: "npx",
      args: ["--yes", "@upstash/context7-mcp@4.9.8"],
      cwd: ".",
      enabled: true,
    },
  },
  {
    id: "n8n-mcp",
    title: "n8n Workflow MCP",
    category: "automation",
    pinnedVersion: "2.106.0",
    packageSpec: "n8n-mcp@2.106.0",
    license: "MIT",
    securityNotes: "czlonkowski/n8n-mcp (przypięty 2.106.0, podpis SLSA + ipaddr.js SSRF guard); działa offline lub z lokalnym URL n8n.",
    description: "Projektowanie, walidacja węzłów i uruchamianie workflow automatyzacji n8n spięte z modułem JARVIS n8n.",
    config: {
      name: "n8n-mcp",
      command: "npx",
      args: ["--yes", "n8n-mcp@2.106.0"],
      cwd: ".",
      enabled: true,
      env: { MCP_MODE: "stdio" },
    },
  },
];

export const OPTIONAL_MCP_EVALUATIONS: OptionalMcpEvaluation[] = [
  {
    id: "browser-use",
    packageSpec: "browser-use (uvx, opcjonalny)",
    decision: "optional_manual",
    license: "MIT",
    rationale: "Użyteczny przy ciężkim scrapingowym autopilocie przeglądarki, ale powiela @playwright/mcp@0.0.86 i wymaga Pythona 3.11+ oraz osobnych kluczy LLM.",
    securityNotes: "Własna pętla agentowa w Pythonie omija JARVIS CostLedger i RiskGuard — zostawiony wyłącznie jako opcja ręczna.",
  },
  {
    id: "mcp-server-fetch",
    packageSpec: "mcp-server-fetch (Python, zastąpiony)",
    decision: "excluded_superseded",
    license: "MIT",
    rationale: "Powiela wbudowany, bezpieczniejszy czytnik SSRF-safe JARVIS-a (`electron/public-page.cjs` + `page-extract.cjs` / `system_browser_read_public`).",
    securityNotes: "Wersje <2026.11.11 miały luki SSRF IPv6 fec0::/10 i obejście robots.txt (GHSA-3rxj-6jhw-qfv7 / CVE-2026-134492).",
  },
  {
    id: "filesystem-mcp",
    packageSpec: "@modelcontextprotocol/server-filesystem@2.4.2",
    decision: "optional_manual",
    license: "MIT",
    rationale: "Powiela `electron/linux-files.cjs` (bezpieczny odczyt $HOME z blokadą sekretów) i `electron/workspace-tools.cjs` (kopie .bak + blokada .git/hooks).",
    securityNotes: "Starsze wersje miały podatności traversal/symlink (CVE-2025-53110 / GHSA-hc55-p739-j48w, naprawione od 2.4.2).",
  },
  {
    id: "git-mcp",
    packageSpec: "mcp-server-git (Python, wyłączony)",
    decision: "excluded_superseded",
    license: "MIT",
    rationale: "Powiela `system_git` z `electron/workspace-tools.cjs` (shell: false, twarda blokada --force / reset --hard / clean -f).",
    securityNotes: "Kilka historycznych GHSA dot. wstrzykiwania ścieżek/argumentów (GHSA-vjqx-cfc4-9h6v, GHSA-j22h-9j4x-23w5).",
  },
  {
    id: "mcp-inspector",
    packageSpec: "@modelcontextprotocol/inspector@2.18.0",
    decision: "developer_cli_only",
    license: "MIT",
    rationale: "Narzędzie developerskie CLI/UI dla człowieka — w samym JARVIS-ie wbudowano bezpieczniejszy Zero-Port MCP Self-Tester bez otwierania portów proxy.",
    securityNotes: "Wcześniejsze wersje miały krytyczne RCE przez proxy (CVE-2025-49596 / GHSA-7f8r-222p-6f5g, łatane >=2.18.0).",
  },
];

let runtimeStates: Record<string, McpCatalogServerState> = {};
const listeners = new Set<(snap: McpCatalogSnapshot) => void>();
let bridgeOverride: McpStdioBridge | null = null;

function buildRuntimeConfig(preset: McpCatalogPreset): McpServerConfig {
  const cfg: McpServerConfig = {
    ...preset.config,
    args: preset.config.args ? preset.config.args.slice() : [],
    env: preset.config.env ? { ...preset.config.env } : {},
  };
  if (preset.id === "n8n-mcp") {
    cfg.env = cfg.env || {};
    cfg.env.MCP_MODE = "stdio";
    const n8nUrl = String(store.settings.n8nUrl || "").trim();
    if (/^https?:\/\//i.test(n8nUrl)) {
      cfg.env.N8N_API_URL = n8nUrl;
    }
    const n8nToken = String(store.settings.n8nToken || "").trim();
    if (n8nToken) {
      cfg.env.N8N_API_KEY = n8nToken;
    }
  }
  return cfg;
}

function initStatesIfEmpty(): void {
  const desktopReady = isDesktop();
  for (const p of MCP_CATALOG_PRESETS) {
    if (!runtimeStates[p.id]) {
      runtimeStates[p.id] = {
        id: p.id,
        title: p.title,
        category: p.category,
        pinnedVersion: p.pinnedVersion,
        packageSpec: p.packageSpec,
        license: p.license,
        securityNotes: p.securityNotes,
        description: p.description,
        status: desktopReady ? "disconnected" : "desktop_only",
        toolsCount: 0,
        toolNames: [],
        lastError: "",
        lastCheckedAt: null,
        lastLatencyMs: null,
        schemaValid: null,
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
    desktopAvailable: desktopReady || Boolean(bridgeOverride),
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

function validateDiscoveredTools(tools: ToolDef[]): boolean {
  if (!Array.isArray(tools) || tools.length === 0) return false;
  for (const t of tools) {
    if (!t || typeof t.name !== "string" || !t.name.trim()) return false;
    if (!t.input_schema || typeof t.input_schema !== "object") return false;
  }
  return true;
}

export async function connectCatalogPreset(
  presetId: McpCatalogServerId,
  opts: { register?: boolean } = {},
): Promise<{ ok: boolean; tools: ToolDef[]; latencyMs?: number; error?: string }> {
  initStatesIfEmpty();
  const preset = MCP_CATALOG_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return { ok: false, tools: [], error: `Nieznany serwer MCP: ${String(presetId)}` };
  }

  const runtimeCfg = buildRuntimeConfig(preset);
  // Walidacja zgodna z kontraktem stdio zanim cokolwiek wyślemy.
  validateStdioConfig(runtimeCfg);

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
      schemaValid: null,
    };
    emit();
    return { ok: false, tools: [], error: err };
  }

  const t0 = Date.now();
  const bridge = getBridge();
  const res = await bridge.connectServer(runtimeCfg, { register: opts.register !== false });
  const latencyMs = Math.max(1, Date.now() - t0);
  if (res.ok) {
    const schemaValid = validateDiscoveredTools(res.tools);
    runtimeStates[preset.id] = {
      ...runtimeStates[preset.id],
      status: "connected",
      toolsCount: res.tools.length,
      toolNames: res.tools.map((t) => t.name),
      lastError: "",
      lastCheckedAt: Date.now(),
      lastLatencyMs: latencyMs,
      schemaValid,
    };
    emit();
    return { ...res, latencyMs };
  }

  const errMsg = res.error || "Nie udało się połączyć z serwerem MCP.";
  runtimeStates[preset.id] = {
    ...runtimeStates[preset.id],
    status: "error",
    toolsCount: 0,
    toolNames: [],
    lastError: errMsg,
    lastCheckedAt: Date.now(),
    lastLatencyMs: latencyMs,
    schemaValid: false,
  };
  emit();
  return { ...res, latencyMs };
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

/**
 * Zero-Port MCP Self-Tester: wykonuje bezpieczny handshake JSON-RPC stdio (initialize -> tools/list),
 * weryfikuje poprawność schematów i mierzy czas odpowiedzi bez otwierania żadnych portów HTTP/proxy.
 */
export async function probeCatalogPresetHealth(presetId: McpCatalogServerId): Promise<McpHealthProbeResult> {
  initStatesIfEmpty();
  const preset = MCP_CATALOG_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return {
      ok: false,
      presetId,
      pinnedVersion: "unknown",
      latencyMs: 0,
      toolsCount: 0,
      schemaValid: false,
      sampleTools: [],
      error: `Nieznany preset MCP: ${String(presetId)}`,
    };
  }
  const wasConnected = runtimeStates[preset.id]?.status === "connected";
  const t0 = Date.now();
  const conn = await connectCatalogPreset(presetId, { register: false });
  const latencyMs = conn.latencyMs || Math.max(1, Date.now() - t0);
  const schemaValid = conn.ok ? validateDiscoveredTools(conn.tools) : false;

  if (!wasConnected && conn.ok) {
    await disconnectCatalogPreset(presetId);
    runtimeStates[preset.id] = {
      ...runtimeStates[preset.id],
      lastLatencyMs: latencyMs,
      schemaValid,
      lastCheckedAt: Date.now(),
    };
    emit();
  }

  return {
    ok: conn.ok && schemaValid,
    presetId,
    pinnedVersion: preset.pinnedVersion,
    latencyMs,
    toolsCount: conn.tools.length,
    schemaValid,
    sampleTools: conn.tools.slice(0, 6).map((t) => t.name),
    error: conn.ok && !schemaValid ? "Serwer MCP zwrócił pustą listę lub niepełny schemat narzędzi." : conn.error,
  };
}

/** Zwraca wyłącznie aktywne serwery i narzędzia, aby orkiestrator nigdy nie proponował martwego serwera MCP. */
export function getAvailableMcpCapabilities(): Array<{
  id: McpCatalogServerId;
  title: string;
  category: McpServerCategory;
  pinnedVersion: string;
  toolNames: string[];
}> {
  const snap = getMcpCatalogState();
  return snap.servers
    .filter((s) => s.status === "connected" && s.toolsCount > 0)
    .map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      pinnedVersion: s.pinnedVersion,
      toolNames: s.toolNames,
    }));
}
