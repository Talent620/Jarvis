/**
 * JARVIS 7.0 — QR Laserowa Różdżka & Remote Stage Bridge
 *
 * Bezpieczna warstwa renderera do uruchamiania mobilnego pilota LAN (bez instalacji APK).
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode, zero replaceAll, zero at()).
 */
import { desktop } from "../desktop";

export type RemoteWandAction =
  | "connected"
  | "stage_boardroom"
  | "stage_eye"
  | "stage_ambient"
  | "stage_stop";

export interface RemoteWandEvent {
  action: RemoteWandAction;
  topic?: string;
  clientIp?: string;
  at: number;
  eventsCount: number;
}

export interface RemoteWandSessionInfo {
  ok: boolean;
  url?: string;
  id?: string;
  expiresAt?: number;
  error?: string;
}

const VALID_ACTIONS: Record<string, RemoteWandAction> = {
  connected: "connected",
  stage_boardroom: "stage_boardroom",
  stage_eye: "stage_eye",
  stage_ambient: "stage_ambient",
  stage_stop: "stage_stop",
};

export function parseRemoteWandEvent(raw: unknown): RemoteWandEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const act = VALID_ACTIONS[String(obj.action || "")];
  if (!act) return null;
  const topic = typeof obj.topic === "string" ? obj.topic.trim().slice(0, 240) : undefined;
  const clientIp = typeof obj.clientIp === "string" ? obj.clientIp.trim().slice(0, 64) : undefined;
  const at = typeof obj.at === "number" && Number.isFinite(obj.at) ? obj.at : Date.now();
  const eventsCount = typeof obj.eventsCount === "number" && Number.isFinite(obj.eventsCount) ? Math.max(0, Math.round(obj.eventsCount)) : 0;
  return { action: act, topic, clientIp, at, eventsCount };
}

export async function startRemoteWandSession(ttlMs = 30 * 60_000): Promise<RemoteWandSessionInfo> {
  const api = desktop();
  if (!api || typeof api.remoteWandStart !== "function") {
    return {
      ok: false,
      error: "Laserowa Różdżka wymaga aplikacji desktopowej Electron (most LAN X11).",
    };
  }
  const res = await api.remoteWandStart({ ttlMs }).catch((e) => ({ ok: false, error: String(e) }));
  return res;
}

export async function stopRemoteWandSession(): Promise<boolean> {
  const api = desktop();
  if (!api || typeof api.remoteWandStop !== "function") return false;
  const res = await api.remoteWandStop().catch(() => ({ ok: false }));
  return Boolean(res && res.ok);
}

export function subscribeRemoteWandEvents(cb: (evt: RemoteWandEvent) => void): () => void {
  const api = desktop();
  if (!api || typeof api.onRemoteWandEvent !== "function") return () => {};
  return api.onRemoteWandEvent((raw) => {
    const parsed = parseRemoteWandEvent(raw);
    if (parsed) cb(parsed);
  });
}
