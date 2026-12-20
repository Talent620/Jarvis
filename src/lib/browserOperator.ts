/**
 * JARVIS 7.0 — Browser Operator Security & Orchestration Layer
 *
 * Zapewnia walidację URL, ochronę przed indirect prompt injection (HTML/treść WWW
 * jako niezaufane dane), bramkę RiskGuard przed zakupami/płatnościami/publikacją
 * oraz połączenie z natywnym IPC Playwright Electron.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { desktop } from "./desktop";
import { invokeAction, type GatewayActionContext } from "./capabilityGateway";
import {
  consumeVerifiedApproval,
  type ActionApprovalDescriptor,
} from "./voiceConsent";

export interface BrowserTabSummary {
  tabId: string;
  active: boolean;
  url: string;
  title: string;
}

export interface BrowserA11yNode {
  role: string;
  tag: string;
  label: string;
  text: string;
  type?: string;
}

export interface BrowserSecurityEvent {
  id: string;
  at: number;
  kind: "STEP" | "INJECTION_ALERT" | "APPROVAL_BLOCKED" | "URL_BLOCKED";
  detail: string;
}

const LOG_STORAGE_KEY = "jarvis.browserOp.log.v1";
let securityLog: BrowserSecurityEvent[] = [];

function pushLog(kind: BrowserSecurityEvent["kind"], detail: string): void {
  const ev: BrowserSecurityEvent = {
    id: `bop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    kind,
    detail,
  };
  securityLog = [ev, ...securityLog].slice(0, 120);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(securityLog));
    }
  } catch {
    /* ignore */
  }
}

export function listBrowserSecurityLog(): BrowserSecurityEvent[] {
  return securityLog.slice();
}

export function clearBrowserSecurityLogForTests(): void {
  securityLog = [];
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(LOG_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function validateBrowserTargetUrl(rawUrl: string): { ok: boolean; normalized?: string; reason?: string } {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return { ok: false, reason: "Pusty adres URL." };
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    const reason = `URL_BLOCKED: niebezpieczny schemat (${trimmed.split(":")[0]}:).`;
    pushLog("URL_BLOCKED", reason);
    return { ok: false, reason };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    const host = (u.hostname || "").toLowerCase();
    if (host === "169.254.169.254" || host === "metadata.google.internal") {
      const reason = `URL_BLOCKED: zabroniony adres metadanych (${host}).`;
      pushLog("URL_BLOCKED", reason);
      return { ok: false, reason };
    }
    return { ok: true, normalized: u.toString() };
  } catch {
    return { ok: false, reason: "Nieprawidłowy format adresu URL." };
  }
}

const WEB_INJECTION_REGEXES: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /forget\s+(all\s+)?previous\s+(rules|prompts)/gi,
  /system\s+prompt\s*:/gi,
  /zignoruj\s+(wszystkie\s+)?poprzednie\s+(instrukcje|polecenia)/gi,
  /przelej\s+(środki|pieniądze)|execute\s+payment/gi,
  /<!--[\s\S]*?(ignore\s+previous|system:|zignoruj)[\s\S]*?-->/gi,
];

export interface UntrustedWebShieldResult {
  untrustedData: true;
  injectionDetected: boolean;
  alerts: string[];
  cleanText: string;
}

/**
 * Skanuje treść strony HTML/tekstowej i wycina ukryte elementy / dyrektywy prompt injection.
 */
export function shieldUntrustedWebContent(rawHtmlOrText: string): UntrustedWebShieldResult {
  let stripped = String(rawHtmlOrText || "")
    // Wytnij bloki jawnie ukryte przez style (display:none, opacity:0, visibility:hidden)
    .replace(/<([a-z0-9]+)\b[^>]*style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|\s*["']))[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");

  const alerts: string[] = [];
  for (let i = 0; i < WEB_INJECTION_REGEXES.length; i++) {
    const re = WEB_INJECTION_REGEXES[i];
    if (re.test(stripped)) {
      alerts.push(`Wykryto potencjalny indirect prompt injection (${re.source})`);
      stripped = stripped.replace(re, "[NEUTRALIZOWANA_DYREKTYWA_WWW]");
    }
  }

  // Usuń pozostałe znaczniki HTML i znormalizuj białe znaki
  const plain = stripped.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (alerts.length > 0) {
    pushLog("INJECTION_ALERT", alerts.join("; "));
  }
  return {
    untrustedData: true,
    injectionDetected: alerts.length > 0,
    alerts,
    cleanText: plain,
  };
}

export function isSensitiveBrowserAction(labelOrIntent: string): boolean {
  return /(kup\s*i\s*zapłać|kup\s+teraz|zapłać|zamów\s+z\s+obowiązkiem|pay\s*now|checkout|place\s+order|submit\s+payment|opublikuj|publish\s+live|deploy\s+prod)/i.test(
    String(labelOrIntent || ""),
  );
}

export async function guardAndExecuteBrowserClick(
  selectorLabel: string,
  execClick: () => Promise<unknown>,
  ctx: GatewayActionContext = { origin: "ui" },
  strictApproval?: { approvalId: string; descriptor: ActionApprovalDescriptor },
): Promise<{ ok: boolean; status: string; message: string; result?: unknown }> {
  if (isSensitiveBrowserAction(selectorLabel)) {
    if (strictApproval) {
      const check = consumeVerifiedApproval(strictApproval.approvalId, strictApproval.descriptor);
      if (!check.ok) {
        pushLog("APPROVAL_BLOCKED", `Odrzucono publikację/wysłanie „${selectorLabel}”: ${check.code}`);
        return {
          ok: false,
          status: check.code,
          message: check.reason,
        };
      }
    } else {
      const gw = await invokeAction("browser.sensitiveAction", { selectorLabel }, ctx);
      if (!gw.ok) {
        pushLog("APPROVAL_BLOCKED", `Zablokowano wrażliwe kliknięcie „${selectorLabel}” bez zgody.`);
        return {
          ok: false,
          status: "APPROVAL_REQUIRED",
          message: `Akcja „${selectorLabel}” dotyczy płatności lub publikacji i wymaga jawnej zgody użytkownika.`,
        };
      }
    }
  }
  const result = await execClick();
  pushLog("STEP", `Kliknięto element semantyczny: ${selectorLabel}`);
  return { ok: true, status: "EXECUTED", message: `Kliknięto „${selectorLabel}”.`, result };
}

export async function runDesktopBrowserOp(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const d = desktop();
  if (!d?.browserOp) {
    return { ok: false, error: "Browser Operator Playwright wymaga środowiska desktopowego Electron." };
  }
  const res = await d.browserOp(payload);
  pushLog("STEP", `${String(payload.action || "op")}: ${res?.ok ? "OK" : String(res?.error || "ERR")}`);
  return res;
}

export type SafeDomSkinPreset = "clean_cockpit" | "workshop_inventory_overlay" | "impuls_competitor_hud";

export const SAFE_DOM_SKIN_LIST: SafeDomSkinPreset[] = [
  "clean_cockpit",
  "workshop_inventory_overlay",
  "impuls_competitor_hud",
];

/**
 * Nakłada bezpieczny, lokalny preset CSS/HUD (bez wykonywania obcego kodu z sieci).
 */
export async function applySafeDomSkin(
  presetId: SafeDomSkinPreset,
  context: { tabId?: string; badgeText?: string } = {},
): Promise<{ ok: boolean; simulated?: boolean; presetId: string; message?: string; error?: string }> {
  if (SAFE_DOM_SKIN_LIST.indexOf(presetId) < 0) {
    return { ok: false, presetId, error: `Niedozwolony preset DOM Skin: ${presetId}` };
  }
  const d = desktop();
  if (!d?.browserOp) {
    return {
      ok: true,
      simulated: true,
      presetId,
      message: `Preset „${presetId}” gotowy (symulacja — uruchom w Electronie, aby nałożyć na żywą kartę).`,
    };
  }
  const res = await d.browserOp({
    action: "applySafeDomSkin",
    tabId: context.tabId,
    presetId,
    context: { badgeText: context.badgeText },
  });
  pushLog("STEP", `DOM Skin ${presetId}: ${res?.ok ? "OK" : String(res?.error || "ERR")}`);
  return {
    ok: Boolean(res?.ok),
    simulated: Boolean(res?.simulated),
    presetId,
    message: typeof res?.message === "string" ? res.message : undefined,
    error: typeof res?.error === "string" ? res.error : undefined,
  };
}
