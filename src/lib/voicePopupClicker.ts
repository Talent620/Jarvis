/**
 * JARVIS VOICE POPUP CLICKER — Jednolite klikanie okien zgód JARVISA oraz zewnętrznych okienek
 * systemowych (Ubuntu AT-SPI2 / Windows UIA / Android Accessibility) za pomocą głosu
 * („potwierdzam”, „akceptuj”, „zatwierdź”, „tak” / „anuluj”).
 *
 * W 100% kompatybilny z Chrome 79 / Samsung S9 (ES2019 — bez lookbehind i bez klas Unicode).
 */

import {
  desktop,
  findUiNodeOnPc,
  hideGhostOverlayOnPc,
  isDesktop,
  mouseActionOnPc,
  showGhostTargetOnPc,
  type UiFindResult,
} from "./desktop";
import { getOmniHudState, respondOmniConfirm } from "./omniPilot";
import { getSentinelState, tryHandleSentinelVoiceReply } from "./omniSentinel";
import {
  hasPendingConsentUI,
  recordSystemActionEvent,
  resolvePendingConsentFromVoice,
} from "./permissions";
import { parseUiTree } from "./phoneAgent";
import { store } from "./store";
import { saGetUiTree, saTapById, systemActionsAvailable } from "./systemActions";
import { parseVoiceConsent } from "./voiceConsent";

export const POPUP_ACCEPT_LABELS = [
  "Akceptuj",
  "Akceptuję",
  "Zezwól",
  "Potwierdź",
  "Potwierdzam",
  "Zatwierdź",
  "Zgadzam się",
  "Kontynuuj",
  "Tak",
  "OK",
  "Accept",
  "Allow",
  "Confirm",
  "Continue",
  "Yes",
] as const;

export const POPUP_CANCEL_LABELS = [
  "Anuluj",
  "Odmów",
  "Nie zezwalaj",
  "Zamknij",
  "Nie",
  "Cancel",
  "Deny",
  "Close",
  "No",
] as const;

const POPUP_CONFIDENTIAL_WINDOW_RE =
  /(?:polkit|pinentry|uwierzyteln|keyring|authentication|hasło|haslo|password|2fa|otp|klucz prywatny|keepass|bitwarden|1password)/i;
const ANDROID_ACCEPT_RE = /^(?:akceptuj[eę]?|zezw[oó]l|potwierd[zź](?:am)?|zatwierd[zź](?:am)?|zgadzam(?:\s+si[eę])?|kontynuuj|tak|ok|accept|allow|confirm|continue|yes)$/i;
const ANDROID_CANCEL_RE = /^(?:anuluj|odm[oó]w|nie\s+zezwalaj|zamknij|nie|cancel|deny|close|no)$/i;

export interface VoicePopupDesktopActuator {
  isDesktop: () => boolean;
  findUiNode: (query: string) => Promise<UiFindResult>;
  mouseAction: typeof mouseActionOnPc;
  ghostShow?: typeof showGhostTargetOnPc;
  ghostHide?: typeof hideGhostOverlayOnPc;
}

export interface VoicePopupAndroidActuator {
  available: () => boolean;
  getUiTree: typeof saGetUiTree;
  tapById: typeof saTapById;
}

export interface ExternalPopupClickResult {
  ok: boolean;
  clickedLabel?: string;
  backend?: string;
  blocked?: boolean;
  message: string;
}

export interface InAppPopupResolution {
  handled: boolean;
  approved?: boolean;
  target?: "permission_dialog" | "omni_pilot" | "omni_sentinel";
  message?: string;
}

/** Pure/UI check: czy w aplikacji czeka teraz jakiekolwiek okno decyzji (PermissionDialog / OmniPilot / Sentinel)? */
export function hasAnyInAppPopupOpen(): boolean {
  try {
    return (
      hasPendingConsentUI() ||
      Boolean(getOmniHudState().confirmRequest) ||
      getSentinelState().status === "awaiting_decision"
    );
  } catch {
    return hasPendingConsentUI();
  }
}

/**
 * Jeśli w aplikacji jest otwarte okno zgody/decyzji, zinterpretuj transkrypcję głosu („potwierdzam”,
 * „akceptuj”, „tak” / „anuluj”, „nie”) i kliknij odpowiedni przycisk programowo.
 */
export async function tryResolveInAppPopupByVoice(transcript: string): Promise<InAppPopupResolution> {
  const clean = String(transcript || "").trim();
  if (!clean) return { handled: false };
  const verdict = parseVoiceConsent(clean);

  if (hasPendingConsentUI() && (verdict === "yes" || verdict === "no")) {
    const approved = verdict === "yes";
    if (resolvePendingConsentFromVoice(approved)) {
      recordSystemActionEvent({
        tool: "voice_confirm_popup",
        risk: "write",
        input: { target: "permission_dialog", approved },
        output: approved ? "Zatwierdzono okno zgody głosem." : "Odrzucono okno zgody głosem.",
        ok: true,
      });
      return {
        handled: true,
        approved,
        target: "permission_dialog",
        message: approved ? "Kliknąłem Zezwól w oknie zgody." : "Kliknąłem Odmów w oknie zgody.",
      };
    }
  }

  if (getOmniHudState().confirmRequest && (verdict === "yes" || verdict === "no")) {
    const approved = verdict === "yes";
    respondOmniConfirm(approved);
    recordSystemActionEvent({
      tool: "voice_confirm_popup",
      risk: "write",
      input: { target: "omni_pilot", approved },
      output: approved ? "Potwierdzono krok OMNI-PILOT głosem." : "Anulowano krok OMNI-PILOT głosem.",
      ok: true,
    });
    return {
      handled: true,
      approved,
      target: "omni_pilot",
      message: approved ? "Potwierdziłem i wykonuję krok na pulpicie." : "Anulowałem krok na pulpicie.",
    };
  }

  if (getSentinelState().status === "awaiting_decision") {
    const sentRes = await tryHandleSentinelVoiceReply(clean);
    if (sentRes.handled) {
      return {
        handled: true,
        approved: sentRes.ok,
        target: "omni_sentinel",
        message: sentRes.spokenText || sentRes.text,
      };
    }
  }

  return { handled: false };
}

/**
 * Odnajdź i kliknij przycisk „Akceptuj / Zezwól / Potwierdź / Tak / OK” (lub „Anuluj / Odmów”)
 * w wyskakującym oknie zewnętrznym na pulpicie (AT-SPI2 / Windows UIA) albo na telefonie Android.
 * Zawsze respektuje twardą blokadę RiskGuard dla pól haseł (`isPassword`) i okien autoryzacji Polkit/2FA.
 */
export async function clickExternalPopupByVoice(
  decision: "accept" | "cancel" = "accept",
  opts: {
    customLabel?: string;
    desktopActuator?: Partial<VoicePopupDesktopActuator>;
    androidActuator?: Partial<VoicePopupAndroidActuator>;
  } = {},
): Promise<ExternalPopupClickResult> {
  const candidates = [
    ...(opts.customLabel?.trim() ? [opts.customLabel.trim()] : []),
    ...(decision === "cancel" ? POPUP_CANCEL_LABELS : POPUP_ACCEPT_LABELS),
  ];

  const deskAct: VoicePopupDesktopActuator = {
    isDesktop,
    findUiNode: findUiNodeOnPc,
    mouseAction: mouseActionOnPc,
    ghostShow: showGhostTargetOnPc,
    ghostHide: hideGhostOverlayOnPc,
    ...opts.desktopActuator,
  };

  if (deskAct.isDesktop()) {
    for (const label of candidates) {
      const hit = await deskAct.findUiNode(label).catch(() => null);
      if (!hit || !hit.ok || !hit.found || !hit.node) continue;
      if ((hit.score ?? 1) < 0.72) continue;
      const node = hit.node;
      const role = String(node.role || "").toLowerCase();
      const ctxText = `${hit.windowTitle || ""} ${node.name || ""}`;
      if (node.isPassword || POPUP_CONFIDENTIAL_WINDOW_RE.test(ctxText) || role.includes("password")) {
        if (store.settings.ghostArEnabled !== false) {
          await deskAct.ghostHide?.("riskguard-popup-blocked").catch(() => {});
        }
        const blockedMsg = "RiskGuard: wyskakujące okno dotyczy hasła / uwierzytelniania systemowego i wymaga ręcznego działania.";
        recordSystemActionEvent({
          tool: "voice_confirm_popup",
          risk: "outbound",
          input: { target: label, windowTitle: hit.windowTitle || "" },
          output: blockedMsg,
          ok: false,
          security: true,
        });
        return { ok: false, blocked: true, message: blockedMsg };
      }

      if (store.settings.ghostArEnabled !== false && deskAct.ghostShow && typeof desktop === "function") {
        await deskAct
          .ghostShow({
            x: node.centerX,
            y: node.centerY,
            width: node.width,
            height: node.height,
            boxX: node.x,
            boxY: node.y,
            role: node.role,
            windowTitle: hit.windowTitle,
            label: node.name || label,
            source: hit.backend === "win-uia" ? "win-uia" : "at-spi2",
            confidence: hit.score ?? 0.94,
            plannedAction: decision === "cancel" ? "Kliknięcie Anuluj" : "Kliknięcie Akceptuj",
            approvalStatus: "confirmed",
            approvalLabel: "✓ Potwierdzone głosem",
            ttlMs: 2500,
          })
          .catch(() => {});
      }

      const clickRes = await deskAct
        .mouseAction({
          action: "click",
          x: node.centerX,
          y: node.centerY,
        })
        .catch((err) => ({ ok: false, message: err instanceof Error ? err.message : String(err) }));

      const clickedName = node.name || label;
      const msg = clickRes.ok
        ? `Kliknąłem „${clickedName}” w aktywnym oknie (${hit.backend || "OS-Tree"}).`
        : `Nie udało się kliknąć „${clickedName}”: ${clickRes.message}`;
      recordSystemActionEvent({
        tool: "voice_confirm_popup",
        risk: "write",
        input: { decision, clickedName, backend: hit.backend || "os-tree" },
        output: msg,
        ok: Boolean(clickRes.ok),
      });
      return {
        ok: Boolean(clickRes.ok),
        clickedLabel: clickedName,
        backend: hit.backend || "os-tree",
        message: msg,
      };
    }
  }

  const andrAct: VoicePopupAndroidActuator = {
    available: systemActionsAvailable,
    getUiTree: saGetUiTree,
    tapById: saTapById,
    ...opts.androidActuator,
  };

  if (andrAct.available()) {
    const rawTree = await andrAct.getUiTree().catch(() => "");
    const elements = parseUiTree(rawTree);
    const re = decision === "cancel" ? ANDROID_CANCEL_RE : ANDROID_ACCEPT_RE;
    const customLower = opts.customLabel?.trim().toLowerCase() || "";
    const matched = elements.find((el) => {
      if (el.isPassword || el.label === "[PASSWORD_BLOCKED]") return false;
      const lbl = String(el.label || "").trim();
      if (!lbl) return false;
      if (customLower && lbl.toLowerCase().includes(customLower)) return true;
      return re.test(lbl);
    });
    if (matched) {
      const tapMsg = await andrAct.tapById(matched.id).catch((e) => `Błąd kliknięcia: ${e instanceof Error ? e.message : String(e)}`);
      const ok = !/błąd|nie udało|blocked|zablokow/i.test(tapMsg);
      recordSystemActionEvent({
        tool: "voice_confirm_popup",
        risk: "write",
        input: { decision, androidId: matched.id, label: matched.label },
        output: tapMsg,
        ok,
      });
      return {
        ok,
        clickedLabel: matched.label,
        backend: "android-accessibility",
        message: ok ? `Kliknąłem „${matched.label}” na telefonie.` : tapMsg,
      };
    }
  }

  return {
    ok: false,
    message:
      decision === "cancel"
        ? "Nie znalazłem teraz otwartego okna z przyciskiem Anuluj / Odmów."
        : "Nie znalazłem teraz otwartego okna z przyciskiem Akceptuj / Zezwól / Potwierdź.",
  };
}
