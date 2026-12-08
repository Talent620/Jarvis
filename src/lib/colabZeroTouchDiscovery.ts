/**
 * JARVIS Zero-Touch Google Colab Discovery (Tier 2 — $0 gdy aktywny)
 *
 * Automatycznie wykrywa serwer Google Colab GPU bez ręcznego wpisywania URL przez użytkownika:
 *  Kanał A: Stały adres w sieci Tailscale (`COLAB_TAILSCALE_HOST`, sprawdza `/api/tags` lub `/v1/models`).
 *  Kanał B: Dynamiczny rejestr `colab_heartbeat.json` (URL tunelu `cloudflared` + `last_seen`).
 *
 * Twarde gwarancje:
 *  - Gdy `last_seen` jest starszy niż 90 sekund lub ping trwa > 1500 ms -> status `SLEEPING`,
 *    omijany przez router w 0 ms bez rzucania błędów!
 *  - ES2019 / Chrome 79 (Samsung S9) safe — zero lookbehind i zero `\p{...}`.
 */

import { store } from "./store";
import { fetchWithConnectTimeout } from "./http";
import { getCredentialVaultConfig } from "./credentialVault";

export type ColabDiscoveryState = "ONLINE" | "SLEEPING" | "UNCONFIGURED";

export interface ColabHeartbeatPayload {
  tunnel_url?: string;
  tailscale_url?: string;
  model?: string;
  gpu?: string;
  vram_gb?: number;
  token?: string;
  last_seen: number | string;
  status?: string;
}

export interface ColabDiscoverySnapshot {
  state: ColabDiscoveryState;
  endpointUrl: string | null;
  channel: "tailscale" | "heartbeat" | "manual_active" | "none";
  model: string | null;
  gpu: string | null;
  token: string;
  lastSeenMs: number | null;
  latencyMs: number | null;
  reason?: string;
  checkedAt: number;
}

export const COLAB_HEARTBEAT_TTL_MS = 90_000;
export const COLAB_FAST_PING_TIMEOUT_MS = 1500;
const HEARTBEAT_STORAGE_KEY = "jarvis.colab.heartbeat.v1";

let cachedSnapshot: ColabDiscoverySnapshot = {
  state: "UNCONFIGURED",
  endpointUrl: null,
  channel: "none",
  model: null,
  gpu: null,
  token: "",
  lastSeenMs: null,
  latencyMs: null,
  checkedAt: 0,
};

function isLocalColabEndpointUrl(raw: string): boolean {
  return /trycloudflare\.com|ngrok(?:-free)?\.(?:app|io|dev)|127\.0\.0\.1:8765|\.ts\.net/i.test(raw || "");
}

function normalizeColabBaseUrl(raw: string): string {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  const withProto = /^https?:\/\//i.test(clean) ? clean : `http://${clean}`;
  return withProto.replace(/\/v1(?:\/chat\/completions|\/models)?\/?$/i, "").replace(/\/+$/, "");
}

/** Parsuje `last_seen` (sekundy epoch, milisekundy epoch lub ISO string) do timestampu w ms. */
export function parseHeartbeatTimestampMs(lastSeen: unknown): number | null {
  if (typeof lastSeen === "number" && Number.isFinite(lastSeen) && lastSeen > 0) {
    return lastSeen < 10_000_000_000 ? lastSeen * 1000 : lastSeen;
  }
  if (typeof lastSeen === "string") {
    const trimmed = lastSeen.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (Number.isFinite(num) && num > 0) {
      return num < 10_000_000_000 ? num * 1000 : num;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Sprawdza, czy znacznik `last_seen` mieści się w progu 90 s (`<= 90_000 ms`). */
export function isHeartbeatFresh(
  lastSeenMs: number | null,
  now = Date.now(),
  maxAgeMs = COLAB_HEARTBEAT_TTL_MS,
): boolean {
  if (lastSeenMs === null || !Number.isFinite(lastSeenMs)) return false;
  return now - lastSeenMs <= maxAgeMs;
}

function loadLocalHeartbeatFromStorage(): ColabHeartbeatPayload | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(HEARTBEAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ColabHeartbeatPayload | null;
    if (!parsed || typeof parsed !== "object") {
      localStorage.removeItem(HEARTBEAT_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    try { localStorage.removeItem(HEARTBEAT_STORAGE_KEY); } catch { /* ignore */ }
    return null;
  }
}

export function saveLocalColabHeartbeat(payload: ColabHeartbeatPayload | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (!payload) {
      localStorage.removeItem(HEARTBEAT_STORAGE_KEY);
      return;
    }
    localStorage.setItem(HEARTBEAT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

/**
 * Szybki ping `/v1/models` lub `/api/tags` z twardym limitem 1500 ms.
 * Jeśli serwer odpowiada wolniej niż `maxPingMs` (1500 ms), zwraca `{ ok: false }`.
 */
export async function probeColabEndpointFast(
  baseUrl: string,
  token = "",
  maxPingMs = COLAB_FAST_PING_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; latencyMs: number; model?: string; kind?: "v1" | "ollama" }> {
  const base = normalizeColabBaseUrl(baseUrl);
  if (!base) return { ok: false, latencyMs: 0 };

  const headers: Record<string, string> = {};
  if (token?.trim()) {
    headers.authorization = `Bearer ${token.trim()}`;
    headers["x-colab-token"] = token.trim();
  }

  const probePaths: Array<{ path: string; kind: "v1" | "ollama" }> = [
    { path: "/v1/models", kind: "v1" },
    { path: "/api/tags", kind: "ollama" },
  ];

  const t0 = Date.now();
  for (const candidate of probePaths) {
    const elapsed = Date.now() - t0;
    const remain = maxPingMs - elapsed;
    if (remain <= 10) return { ok: false, latencyMs: elapsed };
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), remain) : null;
    try {
      const res = await fetchImpl(`${base}${candidate.path}`, {
        method: "GET",
        headers,
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      const latencyMs = Date.now() - t0;
      if (latencyMs > maxPingMs) {
        return { ok: false, latencyMs };
      }
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ name?: string; model?: string }>;
      } | null;
      const model =
        json?.data?.[0]?.id ||
        json?.models?.[0]?.name ||
        json?.models?.[0]?.model ||
        undefined;
      return { ok: true, latencyMs, model, kind: candidate.kind };
    } catch {
      /* spróbuj alternatywny endpoint w ramach pozostałego limitu */
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return { ok: false, latencyMs: Date.now() - t0 };
}

async function fetchHeartbeatFromSources(
  heartbeatUrl: string,
  fetchImpl: typeof fetch,
): Promise<ColabHeartbeatPayload | null> {
  // 1) Elektroniczny odczyt lokalnego pliku `colab_heartbeat.json` (np. z zsynchronizowanego Drive)
  try {
    const desk =
      typeof window !== "undefined"
        ? (window as { jarvisDesktop?: { readColabHeartbeat?: () => Promise<{ ok: boolean; payload?: ColabHeartbeatPayload | null }> } }).jarvisDesktop
        : undefined;
    if (desk?.readColabHeartbeat) {
      const res = await desk.readColabHeartbeat();
      if (res?.ok && res.payload) return res.payload;
    }
  } catch {
    /* ignore */
  }

  // 2) Zdalny endpoint KV / Gist / webhook HTTPS
  if (heartbeatUrl?.trim()) {
    try {
      const res =
        fetchImpl === fetch
          ? await fetchWithConnectTimeout(heartbeatUrl.trim(), { connectTimeoutMs: COLAB_FAST_PING_TIMEOUT_MS }, COLAB_FAST_PING_TIMEOUT_MS)
          : await fetchImpl(heartbeatUrl.trim());
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as ColabHeartbeatPayload | null;
        if (json && typeof json === "object") {
          saveLocalColabHeartbeat(json);
          return json;
        }
      }
    } catch {
      /* ignore */
    }
  }

  // 2.5) Bezpośredni odczyt `colab_heartbeat.json` z Dysku Google zalogowanego użytkownika (działa zarówno na Ubuntu jak i Android APK)
  if (store.settings.colabOAuthRefreshToken?.trim() || store.settings.colabOAuthAccessToken?.trim()) {
    try {
      const { resolveColabAccessToken } = await import("./colabAutoLauncher");
      const { accessToken } = await resolveColabAccessToken();
      if (accessToken) {
        const q = encodeURIComponent("name = 'colab_heartbeat.json' and trashed = false");
        const listUrl = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=1&fields=files(id,name,modifiedTime)`;
        const listRes =
          fetchImpl === fetch
            ? await fetchWithConnectTimeout(
                listUrl,
                { method: "GET", headers: { Authorization: `Bearer ${accessToken}` }, connectTimeoutMs: COLAB_FAST_PING_TIMEOUT_MS },
                COLAB_FAST_PING_TIMEOUT_MS,
              )
            : await fetchImpl(listUrl, { method: "GET", headers: { Authorization: `Bearer ${accessToken}` } });
        if (listRes.ok) {
          const listed = (await listRes.json().catch(() => null)) as { files?: Array<{ id?: string }> } | null;
          const fileId = String(listed?.files?.[0]?.id || "").trim();
          if (fileId) {
            const dlUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
            const dlRes =
              fetchImpl === fetch
                ? await fetchWithConnectTimeout(
                    dlUrl,
                    { method: "GET", headers: { Authorization: `Bearer ${accessToken}` }, connectTimeoutMs: COLAB_FAST_PING_TIMEOUT_MS },
                    COLAB_FAST_PING_TIMEOUT_MS,
                  )
                : await fetchImpl(dlUrl, { method: "GET", headers: { Authorization: `Bearer ${accessToken}` } });
            if (dlRes.ok) {
              const json = (await dlRes.json().catch(() => null)) as ColabHeartbeatPayload | null;
              if (json && typeof json === "object") {
                saveLocalColabHeartbeat(json);
                return json;
              }
            }
          }
        }
      }
    } catch {
      /* ignore Google Drive heartbeat lookup failures */
    }
  }

  // 3) Lokalny cache z localStorage
  return loadLocalHeartbeatFromStorage();
}

/**
 * Pełne Zero-Touch wykrywanie Google Colab GPU (Tailscale + `colab_heartbeat.json`).
 * Nigdy nie rzuca wyjątku i przy nieaktualnym `last_seen` (>90s) lub pingu >1500 ms
 * natychmiast zwraca `SLEEPING`.
 */
export async function refreshColabZeroTouchDiscovery(opts: {
  tailscaleHost?: string;
  heartbeatUrl?: string;
  heartbeatJson?: ColabHeartbeatPayload | null;
  fetchImpl?: typeof fetch;
  now?: number;
} = {}): Promise<ColabDiscoverySnapshot> {
  const now = opts.now ?? Date.now();
  const vaultCfg = getCredentialVaultConfig();
  const tailscaleHost = String(opts.tailscaleHost ?? vaultCfg.colabTailscaleHost ?? "").trim();
  const heartbeatUrl = String(opts.heartbeatUrl ?? vaultCfg.colabHeartbeatUrl ?? "").trim();
  const fetchImpl = opts.fetchImpl ?? fetch;

  // Kanał A: Stały adres w sieci Tailscale
  if (tailscaleHost) {
    const base = normalizeColabBaseUrl(tailscaleHost);
    const probe = await probeColabEndpointFast(base, store.settings.keys?.modal || "", COLAB_FAST_PING_TIMEOUT_MS, fetchImpl);
    if (probe.ok) {
      cachedSnapshot = {
        state: "ONLINE",
        endpointUrl: `${base}/v1`,
        channel: "tailscale",
        model: probe.model || store.settings.colabPreferredModel || null,
        gpu: null,
        token: store.settings.keys?.modal || "colab-tailscale",
        lastSeenMs: now,
        latencyMs: probe.latencyMs,
        checkedAt: now,
      };
      return { ...cachedSnapshot };
    }
  }

  // Kanał B: Dynamiczny rejestr `colab_heartbeat.json`
  const hb = opts.heartbeatJson !== undefined ? opts.heartbeatJson : await fetchHeartbeatFromSources(heartbeatUrl, fetchImpl);
  if (hb) {
    if (opts.heartbeatJson) saveLocalColabHeartbeat(hb);
    const lastSeenMs = parseHeartbeatTimestampMs(hb.last_seen);
    const targetRaw = String(hb.tunnel_url || hb.tailscale_url || "").trim();

    if (String(hb.status || "").toUpperCase() === "SLEEPING" || !isHeartbeatFresh(lastSeenMs, now, COLAB_HEARTBEAT_TTL_MS)) {
      cachedSnapshot = {
        state: "SLEEPING",
        endpointUrl: null,
        channel: "heartbeat",
        model: hb.model || null,
        gpu: hb.gpu || null,
        token: "",
        lastSeenMs,
        latencyMs: null,
        reason: String(hb.status || "").toUpperCase() === "SLEEPING" ? "heartbeat_status_sleeping" : "heartbeat_stale_gt_90s",
        checkedAt: now,
      };
      return { ...cachedSnapshot };
    }

    if (targetRaw) {
      const base = normalizeColabBaseUrl(targetRaw);
      const tok = String(hb.token || store.settings.keys?.modal || "colab-autopilot").trim();
      const probe = await probeColabEndpointFast(base, tok, COLAB_FAST_PING_TIMEOUT_MS, fetchImpl);
      if (probe.ok) {
        cachedSnapshot = {
          state: "ONLINE",
          endpointUrl: `${base}/v1`,
          channel: "heartbeat",
          model: hb.model || probe.model || null,
          gpu: hb.gpu || null,
          token: tok,
          lastSeenMs,
          latencyMs: probe.latencyMs,
          checkedAt: now,
        };
        return { ...cachedSnapshot };
      }
      cachedSnapshot = {
        state: "SLEEPING",
        endpointUrl: null,
        channel: "heartbeat",
        model: hb.model || null,
        gpu: hb.gpu || null,
        token: "",
        lastSeenMs,
        latencyMs: probe.latencyMs,
        reason: "ping_timeout_gt_1500ms",
        checkedAt: now,
      };
      return { ...cachedSnapshot };
    }
  }

  // Fallback: już podłączona ręczna sesja Colab z colabConnect (jeśli aktywna)
  const { getColabStatus } = await import("./colabConnect");
  const manual = getColabStatus();
  const sModalUrl = String(store.settings.modalUrl || "").trim();
  if (manual.state === "online" && manual.endpoint) {
    cachedSnapshot = {
      state: "ONLINE",
      endpointUrl: `${normalizeColabBaseUrl(manual.endpoint)}/v1`,
      channel: "manual_active",
      model: manual.model || store.settings.model || null,
      gpu: manual.gpu || null,
      token: String(store.settings.keys?.modal || "colab-live").trim(),
      lastSeenMs: manual.checkedAt || now,
      latencyMs: manual.latencyMs || null,
      checkedAt: now,
    };
    return { ...cachedSnapshot };
  }

  if (tailscaleHost || (sModalUrl && isLocalColabEndpointUrl(sModalUrl))) {
    cachedSnapshot = {
      state: "SLEEPING",
      endpointUrl: null,
      channel: tailscaleHost ? "tailscale" : "none",
      model: null,
      gpu: null,
      token: "",
      lastSeenMs: null,
      latencyMs: null,
      reason: "unreachable_or_sleeping",
      checkedAt: now,
    };
    return { ...cachedSnapshot };
  }

  cachedSnapshot = {
    state: "UNCONFIGURED",
    endpointUrl: null,
    channel: "none",
    model: null,
    gpu: null,
    token: "",
    lastSeenMs: null,
    latencyMs: null,
    checkedAt: now,
  };
  return { ...cachedSnapshot };
}

/**
 * Odczyt synchroniczny w 0 ms dla FrontierCascadeRouter.
 * Automatycznie degraduje wygasły cache (`last_seen > 90s`) do `SLEEPING` w 0 ms!
 */
export function getColabZeroTouchSnapshot(now = Date.now()): ColabDiscoverySnapshot {
  if (
    cachedSnapshot.state === "ONLINE" &&
    cachedSnapshot.lastSeenMs !== null &&
    !isHeartbeatFresh(cachedSnapshot.lastSeenMs, now, COLAB_HEARTBEAT_TTL_MS)
  ) {
    cachedSnapshot = {
      ...cachedSnapshot,
      state: "SLEEPING",
      endpointUrl: null,
      reason: "heartbeat_stale_gt_90s",
      checkedAt: now,
    };
  }
  return { ...cachedSnapshot };
}

export function markColabSleepingOnFailure(reason = "connection_failed", now = Date.now()): void {
  cachedSnapshot = {
    ...cachedSnapshot,
    state: "SLEEPING",
    endpointUrl: null,
    reason,
    checkedAt: now,
  };
}

export function setColabDiscoverySnapshotForTests(snap: Partial<ColabDiscoverySnapshot>): void {
  cachedSnapshot = {
    ...cachedSnapshot,
    ...snap,
  };
}

export function resetColabDiscoveryForTests(): void {
  saveLocalColabHeartbeat(null);
  cachedSnapshot = {
    state: "UNCONFIGURED",
    endpointUrl: null,
    channel: "none",
    model: null,
    gpu: null,
    token: "",
    lastSeenMs: null,
    latencyMs: null,
    checkedAt: 0,
  };
}
