import { App } from "@capacitor/app";
import { SendIntent } from "send-intent";
import { Capacitor } from "@capacitor/core";

// Obsługa: 1) deep-linków/skrótów (jarvis://run?text=..., jarvis-colab://..., jarvis://colab?...),
// 2) udostępnień (Android Share).
// Polecenia tekstowe wstawia bezpiecznie do pola rozmowy, a kod parowania Colab łączy w 1 kliku.

const COLAB_PAIRING_IN_TEXT_RE = /\b(jarvis-colab(?:-http)?:\/\/[^\s"'<>]+|jarvis:\/\/colab\?[^\s"'<>]+)/i;
const MODAL_PAIRING_IN_TEXT_RE = /\b(jarvis-modal:\/\/[^\s"'<>]+)/i;

/** Wyciągnij kod parowania Google Colab z deep-linka lub udostępnionego tekstu (ES2019 safe). */
export function extractColabPairingUrl(raw?: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^jarvis-colab(?:-http)?:\/\//i.test(s)) return s;
  if (/^jarvis:\/\/colab(?:\?|$)/i.test(s)) return s;
  const m = s.match(COLAB_PAIRING_IN_TEXT_RE);
  return m ? m[1].trim() : null;
}

/** Wyciągnij link parowania Modal GPU (jarvis-modal://...) z deep-linka lub udostępnionego tekstu. */
export function extractModalPairingUrl(raw?: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^jarvis-modal:\/\//i.test(s)) return s;
  const m = s.match(MODAL_PAIRING_IN_TEXT_RE);
  return m ? m[1].trim() : null;
}

function parseRunUrl(url: string): string | null {
  try {
    if (!url.startsWith("jarvis://")) return null;
    const u = new URL(url);
    const text = u.searchParams.get("text");
    return text && text.trim() ? text : null;
  } catch {
    return null;
  }
}

const isWake = (url?: string) => !!url && url.replace(/\/$/, "") === "jarvis://wake";
const isBoss = (url?: string) => !!url && url.replace(/\/$/, "") === "jarvis://boss";

export function registerIntents(
  onCommand: (text: string) => void,
  onWake?: () => void,
  onBoss?: () => void,
  onColabPairing?: (pairingUrl: string) => void,
  onUbuntuPairing?: (pairingUrl: string) => void,
  onModalPairing?: (pairingUrl: string) => void,
): () => void {
  let disposed = false;

  let lastHandledUrl = "";
  let lastHandledAt = 0;

  const route = (url?: string) => {
    const trimmed = String(url || "").trim();
    if (!trimmed) return;
    const now = Date.now();
    if (trimmed === lastHandledUrl && now - lastHandledAt < 2500) return;
    lastHandledUrl = trimmed;
    lastHandledAt = now;
    const ubuntuMatch = trimmed.match(/(jarvis-(?:ubuntu|live):\/\/[^\s"'<>]+)/i);
    if (ubuntuMatch && onUbuntuPairing) { onUbuntuPairing(ubuntuMatch[1].trim()); return; }
    const modal = extractModalPairingUrl(trimmed);
    if (modal && onModalPairing) { onModalPairing(modal); return; }
    const colab = extractColabPairingUrl(trimmed);
    if (colab && onColabPairing) { onColabPairing(colab); return; }
    if (isBoss(trimmed)) { onBoss?.(); return; }
    if (isWake(trimmed)) { onWake?.(); return; }
    const cmd = parseRunUrl(trimmed);
    if (cmd) onCommand(cmd);
  };

  // Skróty / deep-linki przy uruchomieniu (Android/iOS Capacitor).
  App.getLaunchUrl()
    .then((res) => { if (!disposed) route(res?.url); })
    .catch(() => {});

  const sub = App.addListener("appUrlOpen", (data) => route(data.url));

  // Deep-linki 1-klik na Ubuntu / Windows Desktop (Electron jarvis-colab://..., jarvis-ubuntu://..., jarvis://...).
  const desktopBridge =
    typeof window !== "undefined"
      ? (window as unknown as {
          jarvisDesktop?: {
            consumeDeepLink?: () => Promise<string>;
            onDeepLink?: (cb: (url: string) => void) => () => void;
          };
        }).jarvisDesktop
      : undefined;

  desktopBridge?.consumeDeepLink?.()
    .then((url) => { if (!disposed && url) route(url); })
    .catch(() => {});
  const offDesktopDeepLink = desktopBridge?.onDeepLink?.((url) => {
    if (!disposed) route(url);
  });

  // Udostępnienia (Android Share → JARVIS).
  const checkShare = () => {
    if (!Capacitor.isNativePlatform()) return;
    SendIntent.checkSendIntentReceived()
      .then((intent) => {
        const shared = intent?.title || intent?.description || intent?.url;
        if (shared) {
          const text = typeof shared === "string" ? shared : String(shared);
          const ubuntuMatch = text.match(/(jarvis-(?:ubuntu|live):\/\/[^\s"'<>]+)/i);
          const modal = extractModalPairingUrl(text);
          const colab = extractColabPairingUrl(text);
          if (ubuntuMatch && onUbuntuPairing) {
            onUbuntuPairing(ubuntuMatch[1].trim());
          } else if (modal && onModalPairing) {
            onModalPairing(modal);
          } else if (colab && onColabPairing) {
            onColabPairing(colab);
          } else {
            onCommand(text);
          }
          try {
            SendIntent.finish();
          } catch {
            /* ignore */
          }
        }
      })
      .catch(() => {});
  };
  checkShare();
  const resumeSub = App.addListener("resume", checkShare);

  return () => {
    disposed = true;
    sub.then((s) => s.remove()).catch(() => {});
    resumeSub.then((s) => s.remove()).catch(() => {});
    try { offDesktopDeepLink?.(); } catch { /* ignore */ }
  };
}
