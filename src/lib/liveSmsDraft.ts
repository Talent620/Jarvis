// === Stan aktywnego szkicu / statusu SMS podczas rozmowy na żywo (LiveOverlay) ===
// Pozwala JARVIS-owi pokazać edytowalny podgląd SMS-a i potwierdzenie wysyłki BEZ opuszczania
// ekranu rozmowy głosowej na Androidzie oraz zapamiętać nadawcę ostatnio przeczytanego SMS-a
// do naturalnych poleceń „odpisz mu / jej…”.

export type LiveSmsDraftStatus = "draft" | "sending" | "sent" | "error";

export interface LiveSmsDraft {
  id: string;
  recipientLabel: string;
  number: string;
  body: string;
  status: LiveSmsDraftStatus;
  detail?: string;
  updatedAt: number;
}

export interface LastReadSmsPeer {
  address: string;
  contactName?: string;
  updatedAt: number;
}

const LAST_PEER_TTL_MS = 15 * 60_000;

let activeDraft: LiveSmsDraft | null = null;
let lastReadPeer: LastReadSmsPeer | null = null;
const listeners = new Set<(draft: LiveSmsDraft | null) => void>();

function emit(): void {
  const snap = activeDraft ? { ...activeDraft } : null;
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* ignore listener errors */
    }
  });
}

export function getLiveSmsDraft(): LiveSmsDraft | null {
  return activeDraft ? { ...activeDraft } : null;
}

export function setLiveSmsDraft(
  patch: Partial<LiveSmsDraft> & { number: string; body: string },
): LiveSmsDraft {
  const now = Date.now();
  const next: LiveSmsDraft = {
    id: patch.id || activeDraft?.id || `sms_${now.toString(36)}`,
    recipientLabel: String(patch.recipientLabel || patch.number || "").trim(),
    number: String(patch.number || "").trim(),
    body: String(patch.body ?? ""),
    status: patch.status || "draft",
    ...(patch.detail !== undefined ? { detail: patch.detail } : {}),
    updatedAt: now,
  };
  activeDraft = next;
  emit();
  return { ...next };
}

export function clearLiveSmsDraft(): void {
  if (!activeDraft) return;
  activeDraft = null;
  emit();
}

export function subscribeLiveSmsDraft(cb: (draft: LiveSmsDraft | null) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function rememberLastReadSmsPeer(peer: { address: string; contactName?: string }): void {
  const addr = String(peer.address || "").trim();
  if (!addr) return;
  lastReadPeer = {
    address: addr,
    ...(peer.contactName && peer.contactName.trim() ? { contactName: peer.contactName.trim() } : {}),
    updatedAt: Date.now(),
  };
}

export function getLastReadSmsPeer(now = Date.now()): LastReadSmsPeer | null {
  if (!lastReadPeer) return null;
  if (now - lastReadPeer.updatedAt > LAST_PEER_TTL_MS) {
    lastReadPeer = null;
    return null;
  }
  return { ...lastReadPeer };
}

export function clearLastReadSmsPeer(): void {
  lastReadPeer = null;
}
