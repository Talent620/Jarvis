/**
 * JARVIS SOVEREIGN NEXUS v5.0 — Asystowane Logowanie & Menadżer Sesji (`assistedLogin.ts`).
 *
 * Zarządza bezpiecznym profilem sesji serwisowych (Google, GitHub, ImPULS Admin, Colab, OpenRouter, własne panele).
 * TWARDE ZASADY BEZPIECZEŃSTWA:
 *  - NIGDY nie przechowuje haseł ani kodów 2FA otwartym tekstem (odrzuca pola hasła),
 *  - Nigdy nie omija CAPTCHA ani 2FA — w takim przypadku przechodzi w jawny stan `waiting_user_auth`,
 *  - Waliduje każdy URL przez `validateBrowserTargetUrl` (blokada `file://`, `javascript:`, nieautoryzowanych IP).
 * 100% ES2019 safe.
 */
import { runDesktopBrowserOp, validateBrowserTargetUrl } from "./browserOperator";

export type AssistedAuthType = "oauth" | "browser_session" | "api_key";
export type AssistedSessionStatus = "idle" | "waiting_user_auth" | "active";

export interface AssistedLoginProfile {
  id: string;
  service: string;
  loginUrl: string;
  accountHint: string;
  authType: AssistedAuthType;
  sessionStatus: AssistedSessionStatus;
  lastVerifiedAt?: number;
  notes?: string;
}

const STORAGE_KEY = "jarvis.loginProfiles.v1";

const DEFAULT_LOGIN_PROFILES: AssistedLoginProfile[] = [
  {
    id: "google",
    service: "Google / Gmail / Drive",
    loginUrl: "https://accounts.google.com/",
    accountHint: "Konto właściciela Google OAuth",
    authType: "oauth",
    sessionStatus: "idle",
  },
  {
    id: "impuls-admin",
    service: "ImPULS Akademia (/admin)",
    loginUrl: "https://impuls-akademia.51.170.224.195.sslip.io/admin",
    accountHint: "Panel właściciela ImPULS",
    authType: "browser_session",
    sessionStatus: "idle",
  },
  {
    id: "github",
    service: "GitHub (Repozytoria & Wydania)",
    loginUrl: "https://github.com/login",
    accountHint: "Talent620",
    authType: "browser_session",
    sessionStatus: "idle",
  },
  {
    id: "colab",
    service: "Google Colab Pro+ GPU",
    loginUrl: "https://colab.research.google.com/",
    accountHint: "Konto Colab GPU",
    authType: "browser_session",
    sessionStatus: "idle",
  },
  {
    id: "openrouter",
    service: "OpenRouter / AI Models",
    loginUrl: "https://openrouter.ai/keys",
    accountHint: "Klucze darmowych modeli",
    authType: "api_key",
    sessionStatus: "idle",
  },
];

function saveProfiles(profiles: AssistedLoginProfile[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
    }
  } catch {
    /* ignore */
  }
}

export function listLoginProfiles(): AssistedLoginProfile[] {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_LOGIN_PROFILES.map((p) => ({ ...p }));
}

export function addOrUpdateLoginProfile(params: {
  id?: string;
  service: string;
  loginUrl: string;
  accountHint?: string;
  authType?: AssistedAuthType;
  password?: unknown;
}): { ok: boolean; profile?: AssistedLoginProfile; error?: string } {
  if (params.password !== undefined && String(params.password).trim().length > 0) {
    return {
      ok: false,
      error: "SECURITY_BLOCK: zabronione jest przekazywanie i zapisywanie haseł otwartym tekstem w profilach logowania.",
    };
  }
  const urlCheck = validateBrowserTargetUrl(params.loginUrl);
  if (!urlCheck.ok || !urlCheck.normalized) {
    return { ok: false, error: urlCheck.reason || "Nieprawidłowy lub zablokowany adres logowania." };
  }
  const service = String(params.service || "").trim();
  if (service.length < 2) {
    return { ok: false, error: "Podaj nazwę serwisu (min. 2 znaki)." };
  }
  const id =
    String(params.id || service)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || `srv-${Date.now()}`;

  const profiles = listLoginProfiles();
  const idx = profiles.findIndex((p) => p.id === id);
  const nextProfile: AssistedLoginProfile = {
    id,
    service,
    loginUrl: urlCheck.normalized,
    accountHint: String(params.accountHint || "Właściciel").trim(),
    authType: params.authType || "browser_session",
    sessionStatus: idx >= 0 ? profiles[idx].sessionStatus : "idle",
    lastVerifiedAt: idx >= 0 ? profiles[idx].lastVerifiedAt : undefined,
  };
  if (idx >= 0) profiles[idx] = nextProfile;
  else profiles.push(nextProfile);
  saveProfiles(profiles);
  return { ok: true, profile: nextProfile };
}

export function findLoginProfile(serviceOrUrl: string): AssistedLoginProfile | null {
  const q = String(serviceOrUrl || "").toLowerCase().trim();
  if (!q) return null;
  const profiles = listLoginProfiles();
  return (
    profiles.find(
      (p) =>
        p.id.toLowerCase() === q ||
        p.service.toLowerCase().indexOf(q) >= 0 ||
        p.loginUrl.toLowerCase().indexOf(q) >= 0,
    ) || null
  );
}

/**
 * Otwiera izolowaną sesję Browser Operatora na stronie logowania i przechodzi w tryb oczekiwania
 * na zatwierdzenie hasła / 2FA / CAPTCHA przez właściciela (zero omijania zabezpieczeń).
 */
export async function startAssistedLogin(
  serviceOrUrl: string,
  opts: { openInBrowser?: boolean } = {},
): Promise<{
  ok: boolean;
  status: "WAITING_FOR_USER_AUTH" | "FAILED";
  profile?: AssistedLoginProfile;
  message: string;
}> {
  const matched = findLoginProfile(serviceOrUrl);
  let targetUrl = matched?.loginUrl || serviceOrUrl;
  if (!/^https?:\/\//i.test(targetUrl) && /\./.test(targetUrl)) {
    targetUrl = `https://${targetUrl}`;
  }

  const valid = validateBrowserTargetUrl(targetUrl);
  if (!valid.ok || !valid.normalized) {
    return {
      ok: false,
      status: "FAILED",
      message: valid.reason || `Nie rozpoznano bezpiecznego adresu logowania dla „${serviceOrUrl}”.`,
    };
  }

  const profiles = listLoginProfiles();
  let activeProfile: AssistedLoginProfile;
  if (matched) {
    activeProfile = { ...matched, sessionStatus: "waiting_user_auth", notes: "Oczekuje na wpisanie hasła / 2FA przez właściciela." };
    const idx = profiles.findIndex((p) => p.id === matched.id);
    if (idx >= 0) profiles[idx] = activeProfile;
  } else {
    const host = valid.normalized.replace(/^https?:\/\//i, "").split("/")[0];
    activeProfile = {
      id: `panel-${host.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
      service: host,
      loginUrl: valid.normalized,
      accountHint: "Sesja właściciela",
      authType: "browser_session",
      sessionStatus: "waiting_user_auth",
    };
    profiles.push(activeProfile);
  }
  saveProfiles(profiles);

  if (opts.openInBrowser !== false) {
    const winRes = await runDesktopBrowserOp({ action: "open_login_window", url: valid.normalized }).catch(() => ({ ok: false }));
    if (!winRes || !winRes.ok) {
      await runDesktopBrowserOp({ action: "openTab", url: valid.normalized }).catch(() => ({ ok: false }));
    }
  }

  return {
    ok: true,
    status: "WAITING_FOR_USER_AUTH",
    profile: activeProfile,
    message: `Otwarto stronę logowania ${activeProfile.service} (${valid.normalized}). Zaloguj się i potwierdź ewentualne 2FA/CAPTCHA w przeglądarce — po zakończeniu powiedz „potwierdź sesję ${activeProfile.service}”.`,
  };
}

export function confirmAssistedLoginSession(idOrService: string): {
  ok: boolean;
  profile?: AssistedLoginProfile;
  message: string;
} {
  const matched = findLoginProfile(idOrService);
  if (!matched) {
    return { ok: false, message: `Nie znaleziono profilu logowania „${idOrService}”.` };
  }
  const profiles = listLoginProfiles();
  const idx = profiles.findIndex((p) => p.id === matched.id);
  const updated: AssistedLoginProfile = {
    ...matched,
    sessionStatus: "active",
    lastVerifiedAt: Date.now(),
    notes: "Sesja potwierdzona przez właściciela.",
  };
  if (idx >= 0) profiles[idx] = updated;
  saveProfiles(profiles);
  return {
    ok: true,
    profile: updated,
    message: `Sesja dla „${updated.service}” oznaczona jako aktywna.`,
  };
}
