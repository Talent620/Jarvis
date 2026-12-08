/**
 * JARVIS DUAL-CORTEX CLIENT — Bezprzewodowy pilot słuchawek Bluetooth + telefonu Android APK / PWA
 * (100% ES2019 / Chrome 79 safe — bez lookbehind i bez Unicode property escapes).
 */
import { Capacitor } from "@capacitor/core";
import { AppLauncher } from "@capacitor/app-launcher";
import { isDesktop } from "./desktop";
import { fetchTimeout } from "./http";
import { store } from "./store";
import { toast } from "./toast";
import {
  saBack,
  saGetUiTree,
  saOpenApp,
  saScroll,
  saSendSmsDirect,
  saTapById,
  saType,
  systemActionsAvailable,
} from "./systemActions";
import {
  buildBridgeAuthHeaders,
  getPreferredLiveBridgeUrl,
  isLoopbackHostUrl,
  isStandaloneMobileRuntime,
} from "./hostBridgeResolver";

function normalizeLiveUrl(raw?: string): string {
  return getPreferredLiveBridgeUrl(raw);
}

export type DualCortexPeerRole = "android-apk" | "ubuntu-electron" | "mobile-pwa";

export interface DualCortexStepEvent {
  phase: string;
  kind: string;
  detail: string;
  ok: boolean;
  at: number;
}

export interface DualCortexDropItem {
  id: string;
  kind: "url" | "text" | "file";
  value: string;
  title?: string;
  sourceDevice: string;
  targetDevice: string;
  dropUrl?: string;
  at: number;
}

export interface DualCortexStateSnapshot {
  updatedAt: number;
  ubuntu: {
    sessionType: string;
    audioBackend: string;
    headsetConnected: boolean;
    openWindows: Array<{ index: number; id: string; app: string; title: string; active: boolean }>;
    activeWindow: { index: number; id: string; app: string; title: string; active: boolean } | null;
    clipboard: string;
    lastError: string;
    recentProjects: Array<{ name: string; path: string; mtimeMs: number }>;
  };
  android: {
    connected: boolean;
    transport: string;
    peer: {
      peerId: string;
      role: string;
      deviceName: string;
      batteryPct: number | null;
      activeApp: string;
      activeUrl: string;
      hasUiTree: boolean;
      clipboardPreview: string;
      updatedAt: number;
    } | null;
    adbDevices: Array<{ serial: string; model: string; transport: string }>;
  };
  sharedDrop: DualCortexDropItem[];
  recentActions: Array<{ id: string; kind: string; target: string; ok: boolean; verified: boolean; summary: string; at: number }>;
}

export function detectLocalPeerRole(): DualCortexPeerRole {
  try {
    if (Capacitor.getPlatform?.() === "android") return "android-apk";
  } catch {
    /* ignore */
  }
  if (isDesktop()) return "ubuntu-electron";
  return "mobile-pwa";
}

function liveConnectionConfig(): { baseUrl: string; token: string } {
  const s = store.settings as unknown as { jarvisLiveUrl?: string; jarvisLiveToken?: string; liveVoiceUrl?: string; liveVoiceToken?: string };
  const baseUrl = normalizeLiveUrl(s?.jarvisLiveUrl || s?.liveVoiceUrl);
  const token = String(s?.jarvisLiveToken || s?.liveVoiceToken || "").trim();
  return { baseUrl, token };
}

async function resolveLiveSessionHeaders(): Promise<{ baseUrl: string; headers: Record<string, string> }> {
  const { baseUrl, token } = liveConnectionConfig();
  let tok = token;
  if (baseUrl && !tok && !isStandaloneMobileRuntime() && isLoopbackHostUrl(baseUrl)) {
    const r = await fetchTimeout(`${baseUrl}/api/session`, { headers: { "X-Live-Client": "jarvis-ui" } }, 3000).catch(() => null);
    if (r && r.ok) {
      const data = (await r.json().catch(() => null)) as { token?: string } | null;
      if (data?.token) tok = data.token;
    }
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...buildBridgeAuthHeaders(tok, true),
  };
  return { baseUrl, headers };
}

let latestState: DualCortexStateSnapshot | null = null;
const stepHistory: DualCortexStepEvent[] = [];
const stateListeners = new Set<(snap: DualCortexStateSnapshot | null, steps: DualCortexStepEvent[], handoff: DualCortexDropItem | null) => void>();
let lastHandoff: DualCortexDropItem | null = null;

function emitListeners(): void {
  const stepsCopy = stepHistory.slice(0, 20);
  stateListeners.forEach((cb) => {
    try {
      cb(latestState, stepsCopy, lastHandoff);
    } catch {
      /* isolate UI subscriber errors */
    }
  });
}

export function publishDualCortexState(snap: DualCortexStateSnapshot | null): void {
  latestState = snap;
  emitListeners();
}

export function publishDualCortexStep(ev: DualCortexStepEvent): void {
  stepHistory.unshift(ev);
  if (stepHistory.length > 24) stepHistory.length = 24;
  emitListeners();
}

export function publishDualCortexHandoff(item: DualCortexDropItem): void {
  lastHandoff = item;
  emitListeners();
  try {
    if (item.value && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(item.value).catch(() => {});
    }
  } catch {
    /* ignore */
  }
  if (item.kind === "url" && /^https?:\/\//i.test(item.value)) {
    toast(`Odebrano link z ${item.sourceDevice}: ${item.title || item.value.slice(0, 48)}`, {
      label: "Otwórz",
      onClick: () => {
        if (systemActionsAvailable()) {
          void AppLauncher.openUrl({ url: item.value }).catch(() => {});
        } else if (typeof window !== "undefined") {
          window.open(item.value, "_blank", "noopener");
        }
      },
    });
  } else {
    toast(`Odebrano treść z ${item.sourceDevice}: ${item.value.slice(0, 60)}`);
  }
}

export function getLatestDualCortexSnapshot(): {
  state: DualCortexStateSnapshot | null;
  steps: DualCortexStepEvent[];
  lastHandoff: DualCortexDropItem | null;
} {
  return {
    state: latestState,
    steps: stepHistory.slice(0, 20),
    lastHandoff,
  };
}

export function subscribeDualCortexEvents(
  cb: (snap: DualCortexStateSnapshot | null, steps: DualCortexStepEvent[], handoff: DualCortexDropItem | null) => void,
): () => void {
  stateListeners.add(cb);
  cb(latestState, stepHistory.slice(0, 20), lastHandoff);
  return () => {
    stateListeners.delete(cb);
  };
}

export async function handleLocalPeerRpcRequest(
  action: string,
  args: Record<string, unknown> = {},
): Promise<{ ok: boolean; [k: string]: unknown }> {
  try {
    if (action === "open_url") {
      const url = String(args.url || "").trim();
      if (!/^(?:https?|whatsapp):\/\/\S+$/i.test(url)) {
        return { ok: false, error: "Niedozwolony adres URL do otwarcia." };
      }
      if (systemActionsAvailable()) {
        await AppLauncher.openUrl({ url });
        return { ok: true, opened: url };
      }
      if (typeof window !== "undefined") {
        window.open(url, "_blank", "noopener");
        return { ok: true, opened: url };
      }
      return { ok: false, error: "Brak interfejsu przeglądarki." };
    }

    if (action === "open_app") {
      const app = String(args.app || "").trim();
      if (!app) return { ok: false, error: "Brak nazwy aplikacji." };
      const msg = await saOpenApp(app);
      return { ok: !msg.startsWith("Nie znalazłem") && !msg.startsWith("Błąd") && !msg.startsWith("🛡"), message: msg };
    }

    if (action === "get_ui_tree") {
      const tree = await saGetUiTree();
      return { ok: tree.startsWith("Ekran:"), tree };
    }

    if (action === "tap_by_id") {
      const msg = await saTapById(Number(args.id || 0), args.expectedSignature ? String(args.expectedSignature) : undefined, args.expectedLabel ? String(args.expectedLabel) : undefined);
      return { ok: msg.startsWith("✅"), message: msg };
    }

    if (action === "type") {
      const msg = await saType(String(args.text || ""), args.id ? Number(args.id) : undefined, undefined, Boolean(args.submit));
      return { ok: msg.startsWith("✅"), message: msg };
    }

    if (action === "scroll") {
      const msg = await saScroll(String(args.direction || "down"));
      return { ok: msg.startsWith("✅"), message: msg };
    }

    if (action === "back") {
      const msg = await saBack();
      return { ok: msg.startsWith("✅"), message: msg };
    }

    if (action === "send_sms") {
      const res = await saSendSmsDirect(String(args.contact || args.number || ""), String(args.message || ""), true);
      return { ...res, ok: res.ok };
    }

    return { ok: false, error: "Nieobsługiwana akcja RPC: " + action };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function collectLocalPeerTelemetry(): Promise<{
  role: DualCortexPeerRole;
  deviceName: string;
  batteryPct: number | null;
  activeApp: string;
  activeUrl: string;
}> {
  const role = detectLocalPeerRole();
  const deviceName = role === "android-apk" ? "Android Telefon (APK)" : role === "ubuntu-electron" ? "Ubuntu Desktop" : "Mobilny Pilot (PWA)";
  let batteryPct: number | null = null;
  try {
    const nav = typeof navigator !== "undefined" ? (navigator as unknown as { getBattery?: () => Promise<{ level: number }> }) : null;
    if (nav && typeof nav.getBattery === "function") {
      const b = await nav.getBattery();
      if (typeof b?.level === "number") batteryPct = Math.round(b.level * 100);
    }
  } catch {
    /* ignore */
  }
  const activeUrl = typeof window !== "undefined" && /^https?:\/\//i.test(window.location?.href || "") ? window.location.href : "";
  return {
    role,
    deviceName,
    batteryPct,
    activeApp: role === "android-apk" ? "JARVIS Mobile" : "JARVIS UI",
    activeUrl,
  };
}

let headsetCleanupFn: (() => void) | null = null;
let wakeLockSentinel: { release?: () => Promise<void> } | null = null;

export async function enableHeadsetCommandMode(handlers: {
  onToggleMute?: () => void;
  onBargeIn?: () => void;
  onEmergencyStop?: () => void;
}): Promise<{ ok: boolean; wakeLock: boolean; mediaSession: boolean }> {
  disableHeadsetCommandMode();
  let wakeLockOk = false;
  let mediaSessionOk = false;

  try {
    const nav = typeof navigator !== "undefined" ? (navigator as unknown as { wakeLock?: { request: (type: "screen") => Promise<{ release?: () => Promise<void> }> } }) : null;
    if (nav?.wakeLock?.request) {
      wakeLockSentinel = await nav.wakeLock.request("screen");
      wakeLockOk = true;
    }
  } catch {
    wakeLockOk = false;
  }

  try {
    const nav = typeof navigator !== "undefined" ? (navigator as unknown as { mediaSession?: MediaSession }) : null;
    if (nav?.mediaSession && typeof nav.mediaSession.setActionHandler === "function") {
      nav.mediaSession.setActionHandler("play", () => handlers.onToggleMute?.());
      nav.mediaSession.setActionHandler("pause", () => handlers.onBargeIn?.());
      nav.mediaSession.setActionHandler("stop", () => handlers.onEmergencyStop?.());
      mediaSessionOk = true;
    }
  } catch {
    mediaSessionOk = false;
  }

  headsetCleanupFn = () => {
    if (wakeLockSentinel?.release) {
      void wakeLockSentinel.release().catch(() => {});
      wakeLockSentinel = null;
    }
    try {
      const nav = typeof navigator !== "undefined" ? (navigator as unknown as { mediaSession?: MediaSession }) : null;
      if (nav?.mediaSession && typeof nav.mediaSession.setActionHandler === "function") {
        nav.mediaSession.setActionHandler("play", null);
        nav.mediaSession.setActionHandler("pause", null);
        nav.mediaSession.setActionHandler("stop", null);
      }
    } catch {
      /* ignore */
    }
  };

  return { ok: wakeLockOk || mediaSessionOk, wakeLock: wakeLockOk, mediaSession: mediaSessionOk };
}

export function disableHeadsetCommandMode(): void {
  if (headsetCleanupFn) {
    headsetCleanupFn();
    headsetCleanupFn = null;
  }
}

export async function fetchDualCortexState(refresh = true): Promise<DualCortexStateSnapshot | null> {
  try {
    const { baseUrl, headers } = await resolveLiveSessionHeaders();
    if (!baseUrl) return null;
    const res = await fetchTimeout(`${baseUrl}/api/cortex/state${refresh ? "?refresh=1" : ""}`, { headers }, 5000);
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; state?: DualCortexStateSnapshot };
    if (data?.state) publishDualCortexState(data.state);
    return data?.state || null;
  } catch {
    return null;
  }
}

export async function sendDualCortexCommand(text: string): Promise<{ ok: boolean; handled?: boolean; result?: { spokenSummary?: string; requiresConfirmation?: boolean }; error?: string }> {
  try {
    const { baseUrl, headers } = await resolveLiveSessionHeaders();
    if (!baseUrl) return { ok: false, error: "Tryb Standalone Mobile — brak sparowanego hosta :3230." };
    const unrestricted = store.settings.autonomyProfile === "UNRESTRICTED" && store.settings.requireConsentAlways !== true;
    const res = await fetchTimeout(`${baseUrl}/api/cortex/command`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text, unrestricted }),
    }, 15_000);
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      handled?: boolean;
      result?: { spokenSummary?: string; requiresConfirmation?: boolean };
      steps?: DualCortexStepEvent[];
      state?: DualCortexStateSnapshot;
      error?: string;
    } | null;
    if (!res.ok || !data) return { ok: false, error: data?.error || `HTTP ${res.status}` };
    if (Array.isArray(data.steps)) {
      for (const s of data.steps) publishDualCortexStep(s);
    }
    if (data.state) publishDualCortexState(data.state);
    return { ok: Boolean(data.ok), handled: data.handled, result: data.result };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function pushCrossDeviceHandoff(opts: { value: string; title?: string; targetDevice?: "android" | "ubuntu"; kind?: "url" | "text" }): Promise<{ ok: boolean; item?: DualCortexDropItem; error?: string }> {
  try {
    const { baseUrl, headers } = await resolveLiveSessionHeaders();
    if (!baseUrl) return { ok: false, error: "Tryb Standalone Mobile — brak sparowanego hosta :3230." };
    const res = await fetchTimeout(`${baseUrl}/api/cortex/handoff`, {
      method: "POST",
      headers,
      body: JSON.stringify(opts),
    }, 8000);
    const data = (await res.json().catch(() => null)) as { ok?: boolean; item?: DualCortexDropItem; state?: DualCortexStateSnapshot; error?: string } | null;
    if (!res.ok || !data?.ok) return { ok: false, error: data?.error || `HTTP ${res.status}` };
    if (data.state) publishDualCortexState(data.state);
    return { ok: true, item: data.item };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function triggerDualCortexEmergencyStop(): Promise<{ ok: boolean; summary: string }> {
  const res = await sendDualCortexCommand("stop");
  return {
    ok: res.ok,
    summary: res.result?.spokenSummary || (res.ok ? "Zatrzymano wszystkie akcje." : res.error || "Nie udało się połączyć z JARVIS Live."),
  };
}
