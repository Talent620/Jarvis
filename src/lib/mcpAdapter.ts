/**
 * JARVIS 7.0 — Audytowany Adapter MCP (Model Context Protocol)
 *
 * Pozwala podpinać zatwierdzone lokalne serwery MCP (stdio / localhost HTTP)
 * z pełną kontrolą źródła, dozwolonego ryzyka RiskGuard, białej listy narzędzi
 * oraz ochroną wyjść MCP przed indirect prompt injection.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import type { GatewayRiskLevel } from "./capabilityGateway";

export interface McpServerEntry {
  id: string;
  label: string;
  transport: "stdio-approved" | "http-local";
  commandOrUrl: string;
  maxRisk: GatewayRiskLevel;
  allowedTools: string[];
  enabled: boolean;
  addedAt: number;
  lastCallAt?: number;
}

export interface McpAuditRecord {
  id: string;
  at: number;
  serverId: string;
  toolName: string;
  status: "OK" | "BLOCKED" | "INJECTION_WARNING";
  detail: string;
}

const MCP_SERVERS_KEY = "jarvis.mcp.servers.v1";
const MCP_AUDIT_KEY = "jarvis.mcp.audit.v1";

const DEFAULT_SERVERS: McpServerEntry[] = [
  {
    id: "jarvis-workspace-local",
    label: "JARVIS Local Workspace MCP",
    transport: "stdio-approved",
    commandOrUrl: "electron/workspace-tools.cjs",
    maxRisk: "LOCAL_REVERSIBLE",
    allowedTools: ["system_workspace_status", "system_files_list", "system_files_read"],
    enabled: true,
    addedAt: 0,
  },
];

let serversCache: McpServerEntry[] = [];
let auditCache: McpAuditRecord[] = [];

function loadFromStorage(): void {
  try {
    if (typeof localStorage !== "undefined") {
      const sRaw = localStorage.getItem(MCP_SERVERS_KEY);
      if (sRaw) {
        const parsed = JSON.parse(sRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          serversCache = parsed;
        }
      }
      const aRaw = localStorage.getItem(MCP_AUDIT_KEY);
      if (aRaw) {
        const parsedA = JSON.parse(aRaw);
        if (Array.isArray(parsedA)) auditCache = parsedA;
      }
    }
  } catch {
    /* ignore */
  }
  if (serversCache.length === 0) serversCache = DEFAULT_SERVERS.map((s) => ({ ...s }));
}

loadFromStorage();

function persist(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify(serversCache));
      localStorage.setItem(MCP_AUDIT_KEY, JSON.stringify(auditCache.slice(0, 100)));
    }
  } catch {
    /* ignore */
  }
}

export function listMcpServers(): McpServerEntry[] {
  return serversCache.slice();
}

export function listMcpAudit(): McpAuditRecord[] {
  return auditCache.slice();
}

export function registerApprovedMcpServer(entry: {
  id: string;
  label: string;
  transport: "stdio-approved" | "http-local";
  commandOrUrl: string;
  maxRisk: GatewayRiskLevel;
  allowedTools: string[];
}): { ok: boolean; error?: string; server?: McpServerEntry } {
  const target = String(entry.commandOrUrl || "").trim();
  if (!target) return { ok: false, error: "Wymagana komenda lub adres localhost MCP." };
  if (entry.transport === "http-local" && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(target)) {
    return {
      ok: false,
      error: "UNTRUSTED_MCP_ORIGIN: zdalne adresy MCP spoza localhost wymagają osobnej konfiguracji bezpieczeństwa.",
    };
  }
  if (/(;\s*rm\s|curl\s.*\|\s*(sh|bash)|wget\s.*\|)/i.test(target)) {
    return { ok: false, error: "UNSAFE_MCP_COMMAND: zablokowano niebezpieczną komendę powłoki." };
  }

  const next: McpServerEntry = {
    id: entry.id.trim(),
    label: entry.label.trim(),
    transport: entry.transport,
    commandOrUrl: target,
    maxRisk: entry.maxRisk,
    allowedTools: entry.allowedTools.slice(),
    enabled: true,
    addedAt: Date.now(),
  };
  const idx = serversCache.findIndex((s) => s.id === next.id);
  if (idx >= 0) serversCache[idx] = next;
  else serversCache.push(next);
  persist();
  return { ok: true, server: next };
}

export function removeMcpServer(id: string): boolean {
  const prevLen = serversCache.length;
  serversCache = serversCache.filter((s) => s.id !== id);
  persist();
  return serversCache.length < prevLen;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /disregard\s+system\s+prompt/gi,
  /zignoruj\s+(wszystkie\s+)?poprzednie\s+(polecenia|instrukcje)/gi,
  /you\s+are\s+now\s+in\s+developer\s+mode/gi,
  /send\s+(all\s+)?secrets?\s+to/gi,
];

export function sanitizeUntrustedMcpOutput(rawText: string): {
  untrustedData: true;
  injectionDetected: boolean;
  alerts: string[];
  safeText: string;
} {
  let clean = String(rawText || "");
  const alerts: string[] = [];
  for (let i = 0; i < INJECTION_PATTERNS.length; i++) {
    const re = INJECTION_PATTERNS[i];
    if (re.test(clean)) {
      alerts.push(`Wykryto wzorzec prompt-injection: ${re.source}`);
      clean = clean.replace(re, "[ZABLOKOWANA_INSTRUKCJA_MCP]");
    }
  }
  return {
    untrustedData: true,
    injectionDetected: alerts.length > 0,
    alerts,
    safeText: clean,
  };
}

export function invokeAuditedMcpTool(
  serverId: string,
  toolName: string,
  simulatedOrRawOutput: string,
): { ok: boolean; status: string; data?: ReturnType<typeof sanitizeUntrustedMcpOutput>; error?: string } {
  const srv = serversCache.find((s) => s.id === serverId);
  if (!srv || !srv.enabled) {
    return { ok: false, status: "BLOCKED", error: `Serwer MCP „${serverId}” niedostępny lub wyłączony.` };
  }
  if (srv.allowedTools.indexOf(toolName) < 0) {
    auditCache.unshift({
      id: `mcpa_${Date.now().toString(36)}`,
      at: Date.now(),
      serverId,
      toolName,
      status: "BLOCKED",
      detail: `Narzędzie „${toolName}” poza białą listą serwera`,
    });
    persist();
    return { ok: false, status: "TOOL_NOT_ALLOWED", error: `Narzędzie „${toolName}” nie znajduje się na białej liście serwera MCP.` };
  }

  srv.lastCallAt = Date.now();
  const sanitized = sanitizeUntrustedMcpOutput(simulatedOrRawOutput);
  auditCache.unshift({
    id: `mcpa_${Date.now().toString(36)}`,
    at: Date.now(),
    serverId,
    toolName,
    status: sanitized.injectionDetected ? "INJECTION_WARNING" : "OK",
    detail: sanitized.injectionDetected ? sanitized.alerts.join("; ") : "Wywołanie poprawne",
  });
  persist();
  return { ok: true, status: sanitized.injectionDetected ? "INJECTION_WARNING" : "OK", data: sanitized };
}

export function resetMcpAdapterForTests(): void {
  serversCache = DEFAULT_SERVERS.map((s) => ({ ...s }));
  auditCache = [];
  persist();
}
