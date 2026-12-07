/**
 * hostBridgeResolver.ts — Uniwersalny resolver trybów pracy Android APK + Desktop + CLI Bridge.
 *
 * Zapewnia 2 pełne, bezszwowe tryby działania (zero założeń `window.electronAPI` ani twardego `127.0.0.1:3230`):
 *  - TRYB A (Standalone Mobile — LTE / poza domem): APK działa samodzielnie z bezp. połączeniem HTTPS
 *    (Google Colab / Modal Serverless / Cloud Free / Local-Device WebAudio+Speech), NIE odpytując `127.0.0.1`.
 *  - TRYB B (Paired Host Bridge — LAN / Tailscale): APK paruje się bezpiecznie z serwerem PC (`:3230`),
 *    automatycznie przełącza trasę `LAN -> Tailscale -> Standalone` i nigdy nie wycieka tokena w URL.
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — zero lookbehind regexów i `\p{...}`.
 */

import { Capacitor } from "@capacitor/core";
import { store } from "./store";

export type HostBridgeMode = "desktop" | "paired-lan" | "paired-tailscale" | "standalone-mobile";
export type HostBridgeRouteKind = "loopback" | "lan" | "tailscale" | "standalone";

export interface HostBridgeConfig {
  lanUrl: string;
  tailscaleUrl: string;
  activeRoute: HostBridgeRouteKind;
  lastProbeAt: number;
  lastOkUrl: string;
  hostName: string;
  fingerprint: string;
}

export interface HostBridgeResolution {
  mode: HostBridgeMode;
  route: HostBridgeRouteKind;
  baseUrl: string;
  token: string;
  reachable: boolean;
  latencyMs: number;
  tailscaleFallbackAvailable: boolean;
  cloudFallbackActive: boolean;
  notice: string;
}

export interface HostMagicPairPayload {
  lanUrl: string;
  tailscaleUrl: string;
  token: string;
  hostName?: string;
  fingerprint?: string;
  ollamaUrl?: string;
  colabPairing?: string;
  modalPairing?: string;
}

export interface ApplyMagicPairOutcome {
  ok: boolean;
  message: string;
  config: HostBridgeConfig;
  resolution?: HostBridgeResolution;
}

const BRIDGE_STORAGE_KEY = "jarvis.host.bridge.v1";

const DEFAULT_CONFIG: HostBridgeConfig = {
  lanUrl: "",
  tailscaleUrl: "",
  activeRoute: "standalone",
  lastProbeAt: 0,
  lastOkUrl: "",
  hostName: "",
  fingerprint: "",
};

let cachedConfig: HostBridgeConfig | null = null;
let testStandaloneOverride: boolean | null = null;
const listeners = new Set<(cfg: HostBridgeConfig) => void>();

function notifyListeners(cfg: HostBridgeConfig): void {
  for (const cb of listeners) {
    try {
      cb(cfg);
    } catch {
      /* ignore */
    }
  }
}

export function subscribeHostBridge(cb: (cfg: HostBridgeConfig) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function setStandaloneMobileModeForTests(enabled: boolean | null): void {
  testStandaloneOverride = enabled;
}

export function resetHostBridgeForTests(): void {
  cachedConfig = null;
  testStandaloneOverride = null;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(BRIDGE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function isDesktopBridgePresent(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { jarvisDesktop?: unknown; electronAPI?: unknown };
  return Boolean(w.jarvisDesktop || w.electronAPI);
}

export function isStandaloneMobileRuntime(): boolean {
  if (testStandaloneOverride !== null) return testStandaloneOverride;
  if (isDesktopBridgePresent()) return false;
  if (typeof window === "undefined") return false;

  try {
    if (typeof Capacitor?.isNativePlatform === "function" && Capacitor.isNativePlatform()) {
      return true;
    }
  } catch {
    /* ignore */
  }

  try {
    const capWin = (window as unknown as { Capacitor?: { isNative?: boolean; getPlatform?: () => string } }).Capacitor;
    if (capWin?.isNative) return true;
    const plat = capWin?.getPlatform?.();
    if (plat === "android" || plat === "ios") return true;
  } catch {
    /* ignore */
  }

  try {
    const proto = String(window.location?.protocol || "").toLowerCase();
    if (proto === "capacitor:" || proto === "ionic:" || proto === "app:") return true;
  } catch {
    /* ignore */
  }

  return false;
}

export function normalizeBridgeUrl(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return `${u.protocol}//${u.host}${u.pathname === "/" ? "" : u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}

export function isLoopbackHostUrl(raw?: string): boolean {
  const clean = normalizeBridgeUrl(raw);
  if (!clean) return false;
  try {
    const host = new URL(clean).hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

function classifyPrivateHost(hostname: string): "lan" | "tailscale" | null {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return null;
  if (h.endsWith(".ts.net")) return "tailscale";
  if (h.endsWith(".local")) return "lan";

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!ipv4Match) return null;
  const a = Number(ipv4Match[1]);
  const b = Number(ipv4Match[2]);
  const c = Number(ipv4Match[3]);
  const d = Number(ipv4Match[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return null;

  // Tailscale CGNAT: 100.64.0.0/10
  if (a === 100 && b >= 64 && b <= 127) return "tailscale";
  // Prywatne RFC 1918
  if (a === 10) return "lan";
  if (a === 192 && b === 168) return "lan";
  if (a === 172 && b >= 16 && b <= 31) return "lan";
  return null;
}

export function isPrivateLanOrTailscaleUrl(raw?: string): { ok: boolean; kind: "lan" | "tailscale" | null } {
  const clean = normalizeBridgeUrl(raw);
  if (!clean) return { ok: false, kind: null };
  try {
    const u = new URL(clean);
    const kind = classifyPrivateHost(u.hostname);
    return { ok: kind !== null, kind };
  } catch {
    return { ok: false, kind: null };
  }
}

export function isAllowedBridgeTransportUrl(raw?: string): boolean {
  const clean = normalizeBridgeUrl(raw);
  if (!clean) return false;
  try {
    const u = new URL(clean);
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:") {
      if (isLoopbackHostUrl(clean)) return true;
      return isPrivateLanOrTailscaleUrl(clean).ok;
    }
    return false;
  } catch {
    return false;
  }
}

function readStoredConfig(): HostBridgeConfig {
  if (cachedConfig) return { ...cachedConfig };
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(BRIDGE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<HostBridgeConfig>;
        if (parsed && typeof parsed === "object") {
          cachedConfig = {
            ...DEFAULT_CONFIG,
            lanUrl: isAllowedBridgeTransportUrl(parsed.lanUrl) ? normalizeBridgeUrl(parsed.lanUrl) : "",
            tailscaleUrl: isAllowedBridgeTransportUrl(parsed.tailscaleUrl) ? normalizeBridgeUrl(parsed.tailscaleUrl) : "",
            activeRoute:
              parsed.activeRoute === "loopback" ||
              parsed.activeRoute === "lan" ||
              parsed.activeRoute === "tailscale" ||
              parsed.activeRoute === "standalone"
                ? parsed.activeRoute
                : "standalone",
            lastProbeAt: typeof parsed.lastProbeAt === "number" ? parsed.lastProbeAt : 0,
            lastOkUrl: isAllowedBridgeTransportUrl(parsed.lastOkUrl) ? normalizeBridgeUrl(parsed.lastOkUrl) : "",
            hostName: String(parsed.hostName || "").trim(),
            fingerprint: String(parsed.fingerprint || "").trim(),
          };
          return { ...cachedConfig };
        }
      }
    }
  } catch {
    /* ignore */
  }
  cachedConfig = { ...DEFAULT_CONFIG };
  return { ...cachedConfig };
}

function writeStoredConfig(next: HostBridgeConfig): HostBridgeConfig {
  cachedConfig = { ...next };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(BRIDGE_STORAGE_KEY, JSON.stringify(cachedConfig));
    }
  } catch {
    /* ignore */
  }
  notifyListeners({ ...cachedConfig });
  return { ...cachedConfig };
}

export function getHostBridgeConfig(): HostBridgeConfig {
  const cfg = readStoredConfig();
  const sUrl = normalizeBridgeUrl(store.settings.liveVoiceUrl);
  if (sUrl && !isLoopbackHostUrl(sUrl) && isAllowedBridgeTransportUrl(sUrl)) {
    const priv = isPrivateLanOrTailscaleUrl(sUrl);
    if (priv.kind === "tailscale" && !cfg.tailscaleUrl) {
      cfg.tailscaleUrl = sUrl;
    } else if (!cfg.lanUrl && priv.kind !== "tailscale") {
      cfg.lanUrl = sUrl;
    }
  }
  return cfg;
}

export function saveHostBridgeEndpoints(input: {
  lanUrl?: string;
  tailscaleUrl?: string;
  token?: string;
  activeRoute?: HostBridgeRouteKind;
  lastOkUrl?: string;
  hostName?: string;
  fingerprint?: string;
  liveVoiceUrl?: string;
}): HostBridgeConfig {
  const cur = readStoredConfig();
  const nextLan = input.lanUrl !== undefined
    ? (isAllowedBridgeTransportUrl(input.lanUrl) ? normalizeBridgeUrl(input.lanUrl) : "")
    : cur.lanUrl;
  const nextTs = input.tailscaleUrl !== undefined
    ? (isAllowedBridgeTransportUrl(input.tailscaleUrl) ? normalizeBridgeUrl(input.tailscaleUrl) : "")
    : cur.tailscaleUrl;

  const preferredLive = normalizeBridgeUrl(input.liveVoiceUrl) || nextLan || nextTs || "";
  const route =
    input.activeRoute ||
    (nextLan ? "lan" : nextTs ? "tailscale" : isDesktopBridgePresent() ? "loopback" : "standalone");

  const next: HostBridgeConfig = {
    lanUrl: nextLan,
    tailscaleUrl: nextTs,
    activeRoute: route,
    lastProbeAt: cur.lastProbeAt,
    lastOkUrl: input.lastOkUrl !== undefined ? normalizeBridgeUrl(input.lastOkUrl) : cur.lastOkUrl,
    hostName: input.hostName !== undefined ? String(input.hostName).trim() : cur.hostName,
    fingerprint: input.fingerprint !== undefined ? String(input.fingerprint).trim() : cur.fingerprint,
  };

  const settingsPatch: Partial<typeof store.settings> = {};
  if (preferredLive && isAllowedBridgeTransportUrl(preferredLive)) {
    settingsPatch.liveVoiceUrl = preferredLive;
  }
  if (input.token !== undefined && input.token.trim()) {
    settingsPatch.liveVoiceToken = input.token.trim();
  }
  if (Object.keys(settingsPatch).length > 0) {
    store.setSettings(settingsPatch);
  }

  return writeStoredConfig(next);
}

export function clearHostBridgeEndpoints(opts: { clearToken?: boolean } = {}): HostBridgeConfig {
  const patch: Partial<typeof store.settings> = {
    liveVoiceUrl: isStandaloneMobileRuntime() ? "" : "http://127.0.0.1:3230",
  };
  if (opts.clearToken !== false) {
    patch.liveVoiceToken = "";
  }
  store.setSettings(patch);
  return writeStoredConfig({ ...DEFAULT_CONFIG });
}

/**
 * Zwraca preferowany URL serwera JARVIS Live (:3230).
 * KRYTYCZNE dla Android APK: w trybie Standalone Mobile bez sparowanego hosta zwraca `""`
 * zamiast `"http://127.0.0.1:3230"`, dzięki czemu APK nigdy nie marnuje czasu na próby loopback.
 */
export function getPreferredLiveBridgeUrl(explicitUrl?: string): string {
  const direct = normalizeBridgeUrl(explicitUrl);
  if (direct && isAllowedBridgeTransportUrl(direct)) {
    if (!isStandaloneMobileRuntime() || !isLoopbackHostUrl(direct)) {
      return direct;
    }
  }

  const cfg = getHostBridgeConfig();
  const standalone = isStandaloneMobileRuntime();
  const storedLive = normalizeBridgeUrl(store.settings.liveVoiceUrl);

  if (standalone) {
    if (cfg.lastOkUrl && !isLoopbackHostUrl(cfg.lastOkUrl) && isAllowedBridgeTransportUrl(cfg.lastOkUrl)) {
      return cfg.lastOkUrl;
    }
    if (storedLive && !isLoopbackHostUrl(storedLive) && isAllowedBridgeTransportUrl(storedLive)) {
      return storedLive;
    }
    if (cfg.lanUrl && !isLoopbackHostUrl(cfg.lanUrl)) return cfg.lanUrl;
    if (cfg.tailscaleUrl && !isLoopbackHostUrl(cfg.tailscaleUrl)) return cfg.tailscaleUrl;
    return "";
  }

  if (storedLive && isAllowedBridgeTransportUrl(storedLive)) return storedLive;
  if (cfg.lanUrl) return cfg.lanUrl;
  if (cfg.tailscaleUrl) return cfg.tailscaleUrl;
  return "http://127.0.0.1:3230";
}

export function hasPairedHostBridge(): boolean {
  const url = getPreferredLiveBridgeUrl();
  if (!url) return false;
  if (isStandaloneMobileRuntime() && isLoopbackHostUrl(url)) return false;
  return true;
}

export function buildBridgeAuthHeaders(tokenOverride?: string, includeClient = true): Record<string, string> {
  const tok = String(tokenOverride ?? store.settings.liveVoiceToken ?? "").trim();
  const headers: Record<string, string> = {};
  if (includeClient) {
    headers["X-Live-Client"] = "jarvis-ui";
  }
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
    headers["X-Jarvis-Token"] = tok;
    headers["X-Live-Token"] = tok;
  }
  return headers;
}

async function probeBridgeHealthUrl(
  baseUrl: string,
  token: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; latencyMs: number; hostName?: string; tailscaleUrl?: string }> {
  const clean = normalizeBridgeUrl(baseUrl);
  if (!clean) return { ok: false, latencyMs: 0 };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(400, timeoutMs));
  const t0 = Date.now();
  try {
    const res = await fetchImpl(`${clean}/api/health`, {
      method: "GET",
      headers: buildBridgeAuthHeaders(token, true),
      signal: ctrl.signal,
    });
    const latencyMs = Math.max(1, Date.now() - t0);
    if (!res.ok) return { ok: false, latencyMs };
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data || data.ok === false) return { ok: false, latencyMs };
    const net = (data.network as Record<string, unknown> | undefined) || undefined;
    const tsUrls = Array.isArray(net?.tailscaleUrls) ? (net?.tailscaleUrls as string[]) : [];
    const discoveredTs = tsUrls.find((u) => isAllowedBridgeTransportUrl(u)) || "";
    const hostName = typeof data.hostname === "string" ? data.hostname : "";
    return { ok: true, latencyMs, hostName, tailscaleUrl: discoveredTs };
  } catch {
    return { ok: false, latencyMs: Math.max(1, Date.now() - t0) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Skanuje dostępne trasy mostka w kolejności priorytetów:
 *  - Desktop: loopback `127.0.0.1:3230` (lub ręczny `liveVoiceUrl`).
 *  - Mobile: sparowany `LAN` -> sparowany `Tailscale` -> automatyczny fallback na `Standalone Mobile` (cloud/colab/modal).
 */
export async function resolveActiveHostBridge(
  opts: { forceProbe?: boolean; lanTimeoutMs?: number; tailscaleTimeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<HostBridgeResolution> {
  const cfg = getHostBridgeConfig();
  const token = String(store.settings.liveVoiceToken || "").trim();
  const fetchImpl = opts.fetchImpl || fetch;
  const desktopPresent = isDesktopBridgePresent();
  const standalone = isStandaloneMobileRuntime();
  const storedLive = normalizeBridgeUrl(store.settings.liveVoiceUrl);

  const candidates: Array<{ route: HostBridgeRouteKind; url: string; timeoutMs: number }> = [];
  const seen = new Set<string>();
  const pushCandidate = (route: HostBridgeRouteKind, rawUrl: string, timeoutMs: number) => {
    const clean = normalizeBridgeUrl(rawUrl);
    if (!clean || seen.has(clean) || !isAllowedBridgeTransportUrl(clean)) return;
    if (standalone && isLoopbackHostUrl(clean)) return;
    seen.add(clean);
    candidates.push({ route, url: clean, timeoutMs });
  };

  if (desktopPresent) {
    pushCandidate("loopback", storedLive || "http://127.0.0.1:3230", opts.lanTimeoutMs ?? 900);
  }
  if (cfg.lanUrl) {
    pushCandidate("lan", cfg.lanUrl, opts.lanTimeoutMs ?? 1100);
  }
  if (storedLive && !isLoopbackHostUrl(storedLive)) {
    const priv = isPrivateLanOrTailscaleUrl(storedLive);
    pushCandidate(priv.kind === "tailscale" ? "tailscale" : "lan", storedLive, opts.lanTimeoutMs ?? 1200);
  }
  if (cfg.tailscaleUrl) {
    pushCandidate("tailscale", cfg.tailscaleUrl, opts.tailscaleTimeoutMs ?? 2000);
  }
  if (!standalone && !desktopPresent) {
    pushCandidate("loopback", storedLive || "http://127.0.0.1:3230", opts.lanTimeoutMs ?? 900);
  }

  for (const cand of candidates) {
    const probe = await probeBridgeHealthUrl(cand.url, token, cand.timeoutMs, fetchImpl);
    if (probe.ok) {
      const nextTs = probe.tailscaleUrl && !cfg.tailscaleUrl ? probe.tailscaleUrl : cfg.tailscaleUrl;
      writeStoredConfig({
        ...cfg,
        tailscaleUrl: nextTs,
        activeRoute: cand.route,
        lastProbeAt: Date.now(),
        lastOkUrl: cand.url,
        hostName: probe.hostName || cfg.hostName,
      });
      if (store.settings.liveVoiceUrl !== cand.url) {
        store.setSettings({ liveVoiceUrl: cand.url });
      }
      const mode: HostBridgeMode = desktopPresent
        ? "desktop"
        : cand.route === "tailscale"
          ? "paired-tailscale"
          : cand.route === "lan"
            ? "paired-lan"
            : "desktop";
      return {
        mode,
        route: cand.route,
        baseUrl: cand.url,
        token,
        reachable: true,
        latencyMs: probe.latencyMs,
        tailscaleFallbackAvailable: Boolean(nextTs),
        cloudFallbackActive: false,
        notice:
          cand.route === "tailscale"
            ? `Połączono przez szyfrowany tunel Tailscale (${probe.latencyMs} ms).`
            : cand.route === "lan"
              ? `Połączono z komputerem w sieci domowej LAN (${probe.latencyMs} ms).`
              : `Połączono z lokalnym hostem (${probe.latencyMs} ms).`,
      };
    }
  }

  writeStoredConfig({
    ...cfg,
    activeRoute: "standalone",
    lastProbeAt: Date.now(),
  });

  if (standalone || !desktopPresent) {
    return {
      mode: "standalone-mobile",
      route: "standalone",
      baseUrl: "",
      token,
      reachable: false,
      latencyMs: 0,
      tailscaleFallbackAvailable: Boolean(cfg.tailscaleUrl),
      cloudFallbackActive: true,
      notice: candidates.length > 0
        ? "Komputer hosta jest poza zasięgiem — przełączono autonomicznie na tryb Standalone Mobile (Colab/Modal/Chmura)."
        : "Tryb autonomiczny Standalone Mobile (LTE/poza domem — bezpośrednie HTTPS Colab/Modal/Chmura).",
    };
  }

  return {
    mode: "desktop",
    route: "loopback",
    baseUrl: "http://127.0.0.1:3230",
    token,
    reachable: false,
    latencyMs: 0,
    tailscaleFallbackAvailable: Boolean(cfg.tailscaleUrl),
    cloudFallbackActive: true,
    notice: "Lokalny serwer :3230 nie odpowiada — aktywny fallback chmurowy.",
  };
}

/**
 * 1-klik podłączenie bezpośredniego tunelu HTTPS (Google Colab / Modal) zarówno na Android APK (LTE),
 * jak i na Desktopie — wykrywa schemat `jarvis-colab://`, `jarvis-modal://`, `trycloudflare.com` lub `modal.run`.
 */
export async function connectDirectCloudTunnelOneClick(
  rawInput: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: boolean; kind: "colab" | "modal" | "unknown"; message: string }> {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) {
    return {
      ok: false,
      kind: "unknown",
      message: "Wklej link jarvis-colab://…, jarvis-modal://… albo adres HTTPS tunelu.",
    };
  }

  const looksModal =
    /^jarvis-modal:\/\//i.test(trimmed) ||
    /\.modal\.run\b/i.test(trimmed) ||
    /modalVoiceUrl|brainUrl/i.test(trimmed);

  if (looksModal) {
    const mod = await import("./modalControl");
    const parsed = mod.parseModalPairingInput(trimmed);
    if (parsed && (parsed.brainUrl || parsed.voiceUrl)) {
      const outcome = await mod.connectModalFromInput(trimmed, {
        fetchImpl: opts.fetchImpl,
        timeoutMs: opts.timeoutMs,
      });
      return { ok: outcome.ok, kind: "modal", message: outcome.message };
    }
  }

  const liveCli = await import("./jarvisLiveClient");
  const parsedColab = liveCli.parseColabPairingInput(trimmed);
  if (parsedColab.ok) {
    const colab = await import("./colabConnect");
    const outcome = await colab.connectColabFromInput(trimmed);
    return { ok: outcome.ok, kind: "colab", message: outcome.message };
  }

  // Druga szansa dla Modal nawet bez charakterystycznych słów kluczowych
  const mod = await import("./modalControl");
  const parsedModalFallback = mod.parseModalPairingInput(trimmed);
  if (parsedModalFallback && (parsedModalFallback.brainUrl || parsedModalFallback.voiceUrl)) {
    const outcome = await mod.connectModalFromInput(trimmed, {
      fetchImpl: opts.fetchImpl,
      timeoutMs: opts.timeoutMs,
    });
    return { ok: outcome.ok, kind: "modal", message: outcome.message };
  }

  return {
    ok: false,
    kind: "unknown",
    message: "Nie rozpoznano tunelu Colab ani Modal. Sprawdź format linku.",
  };
}

/**
 * Buduje Magic Link do błyskawicznego parowania telefonu z komputerem (LAN + Tailscale + token).
 * Dla schematu `https` umieszcza dane w fragmencie `#jarvisPair=...`, dzięki czemu token nie trafia do logów HTTP ani Referera.
 */
export function buildHostMagicPairLink(opts: {
  lanUrl?: string;
  tailscaleUrl?: string;
  token?: string;
  hostName?: string;
  fingerprint?: string;
  ollamaUrl?: string;
  appOrigin?: string;
  scheme?: "https" | "jarvis-live";
}): string {
  const params = new URLSearchParams();
  const lan = normalizeBridgeUrl(opts.lanUrl);
  const ts = normalizeBridgeUrl(opts.tailscaleUrl);
  const tok = String(opts.token || "").trim();

  if (lan) params.set("lan", lan);
  if (ts) params.set("ts", ts);
  if (tok) params.set("lt", tok);
  if (opts.hostName) params.set("name", String(opts.hostName).trim());
  if (opts.fingerprint) params.set("fp", String(opts.fingerprint).trim());
  if (opts.ollamaUrl && isAllowedBridgeTransportUrl(opts.ollamaUrl)) {
    params.set("ol", normalizeBridgeUrl(opts.ollamaUrl));
  }

  if (opts.scheme === "jarvis-live") {
    return `jarvis-live://pair?${params.toString()}`;
  }
  const origin = normalizeBridgeUrl(opts.appOrigin) || (lan || ts || "https://localhost");
  return `${origin}/#jarvisPair=${encodeURIComponent(params.toString())}`;
}

export function parseHostMagicPairInput(raw: string): HostMagicPairPayload | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;

  // JSON format
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const lanUrl = normalizeBridgeUrl(String(obj.lanUrl || obj.lan || obj.liveUrl || ""));
      const tailscaleUrl = normalizeBridgeUrl(String(obj.tailscaleUrl || obj.ts || obj.tsUrl || ""));
      const token = String(obj.token || obj.liveToken || obj.lt || "").trim();
      if (!lanUrl && !tailscaleUrl) return null;
      return {
        lanUrl: isAllowedBridgeTransportUrl(lanUrl) ? lanUrl : "",
        tailscaleUrl: isAllowedBridgeTransportUrl(tailscaleUrl) ? tailscaleUrl : "",
        token,
        hostName: typeof obj.hostName === "string" ? obj.hostName : typeof obj.name === "string" ? obj.name : undefined,
        fingerprint: typeof obj.fingerprint === "string" ? obj.fingerprint : typeof obj.fp === "string" ? obj.fp : undefined,
        ollamaUrl: typeof obj.ollamaUrl === "string" ? normalizeBridgeUrl(obj.ollamaUrl) : undefined,
      };
    } catch {
      return null;
    }
  }

  let paramStr = "";
  if (/^(?:jarvis-live|jarvis-ubuntu|jarvis):\/\//i.test(trimmed)) {
    const qIdx = trimmed.indexOf("?");
    if (qIdx < 0) return null;
    paramStr = trimmed.slice(qIdx + 1);
  } else if (trimmed.includes("#jarvisPair=") || trimmed.includes("?jarvisPair=") || trimmed.includes("&jarvisPair=")) {
    const hashIdx = trimmed.indexOf("#");
    const qIdx = trimmed.indexOf("?");
    const container = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : trimmed.slice(qIdx + 1);
    const outer = new URLSearchParams(container);
    paramStr = outer.get("jarvisPair") || outer.get("pair") || "";
  } else if (trimmed.includes("lan=") || trimmed.includes("ts=") || trimmed.includes("lt=") || trimmed.includes("token=")) {
    const qIdx = trimmed.indexOf("?");
    const hIdx = trimmed.indexOf("#");
    paramStr = hIdx >= 0 ? trimmed.slice(hIdx + 1) : qIdx >= 0 ? trimmed.slice(qIdx + 1) : trimmed;
  } else {
    return null;
  }

  if (!paramStr) return null;
  const p = new URLSearchParams(paramStr);
  const rawHost = String(p.get("host") || "").trim();
  const rawPort = String(p.get("lp") || "3230").trim();
  const fallbackHostUrl = rawHost ? `http://${rawHost}:${rawPort}` : "";
  const lanUrl = normalizeBridgeUrl(p.get("lan") || p.get("liveUrl") || fallbackHostUrl);
  const tailscaleUrl = normalizeBridgeUrl(p.get("ts") || p.get("tailscale") || p.get("tsUrl") || "");
  const token = String(p.get("lt") || p.get("token") || "").trim();

  if (!lanUrl && !tailscaleUrl) return null;
  return {
    lanUrl: isAllowedBridgeTransportUrl(lanUrl) ? lanUrl : "",
    tailscaleUrl: isAllowedBridgeTransportUrl(tailscaleUrl) ? tailscaleUrl : "",
    token,
    hostName: p.get("name") || undefined,
    fingerprint: p.get("fp") || undefined,
    ollamaUrl: p.get("ol") ? normalizeBridgeUrl(p.get("ol") || "") : undefined,
  };
}

export async function applyHostMagicPairInput(
  raw: string,
  opts: { probe?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<ApplyMagicPairOutcome> {
  const parsed = parseHostMagicPairInput(raw);
  if (!parsed || (!parsed.lanUrl && !parsed.tailscaleUrl)) {
    return {
      ok: false,
      message: "Nieprawidłowy link lub kod parowania hosta.",
      config: getHostBridgeConfig(),
    };
  }

  const cfg = saveHostBridgeEndpoints({
    lanUrl: parsed.lanUrl,
    tailscaleUrl: parsed.tailscaleUrl,
    token: parsed.token,
    hostName: parsed.hostName,
    fingerprint: parsed.fingerprint,
  });

  if (parsed.ollamaUrl && isAllowedBridgeTransportUrl(parsed.ollamaUrl)) {
    store.setSettings({ ollamaUrl: parsed.ollamaUrl });
  }

  let resolution: HostBridgeResolution | undefined;
  if (opts.probe !== false) {
    resolution = await resolveActiveHostBridge({ forceProbe: true, fetchImpl: opts.fetchImpl });
  }

  return {
    ok: true,
    config: getHostBridgeConfig(),
    resolution,
    message: resolution?.reachable
      ? `Sparowano z hostem${cfg.hostName ? ` (${cfg.hostName})` : ""}: ${resolution.notice}`
      : `Zapisano profile hosta (${[cfg.lanUrl, cfg.tailscaleUrl].filter(Boolean).join(" / ")}).`,
  };
}

/**
 * Sprawdza przy starcie aplikacji adres URL (`location.hash` / `location.search`) pod kątem Magic Linku.
 * KRYTYCZNE BEZPIECZEŃSTWO: natychmiast po odczytaniu czyści token/parametry z paska adresu przez `history.replaceState`.
 */
export function consumeStartupMagicPairFromLocation(
  loc?: { href?: string; search?: string; hash?: string; pathname?: string; origin?: string },
  hist?: { replaceState?: (data: unknown, unused: string, url?: string | URL | null) => void },
): { consumed: boolean; parsed?: HostMagicPairPayload } {
  const targetLoc = loc || (typeof window !== "undefined" ? window.location : undefined);
  const targetHist = hist || (typeof window !== "undefined" ? window.history : undefined);
  if (!targetLoc) return { consumed: false };

  const hash = String(targetLoc.hash || "");
  const search = String(targetLoc.search || "");
  const combined = `${search}${hash}`;
  if (!combined) return { consumed: false };

  const hasPairSignal =
    /jarvisPair=|pair=|bridgeToken=|(?:^|[?&#])lt=|(?:\blan=|\bts=)/i.test(combined);
  if (!hasPairSignal) return { consumed: false };

  const parsed = parseHostMagicPairInput(targetLoc.href || combined);

  // Zawsze czyścimy wrażliwe parametry z paska adresu niezależnie od wyniku parsowania
  try {
    const cleanUrl = `${targetLoc.origin || ""}${targetLoc.pathname || "/"}`;
    if (targetHist && typeof targetHist.replaceState === "function") {
      targetHist.replaceState(null, "", cleanUrl);
    }
  } catch {
    /* ignore */
  }

  if (!parsed) return { consumed: false };

  saveHostBridgeEndpoints({
    lanUrl: parsed.lanUrl,
    tailscaleUrl: parsed.tailscaleUrl,
    token: parsed.token,
    hostName: parsed.hostName,
    fingerprint: parsed.fingerprint,
  });
  if (parsed.ollamaUrl && isAllowedBridgeTransportUrl(parsed.ollamaUrl)) {
    store.setSettings({ ollamaUrl: parsed.ollamaUrl });
  }

  return { consumed: true, parsed };
}
