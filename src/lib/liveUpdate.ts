// === Aktualizacje OTA „błyskawiczne" — sam web-bundle, nie cały APK ===
// Aplikacja jest webowa w natywnej skorupie (Capacitor). Większość zmian (kod/UI) dotyczy tylko
// web-bundla (~1–2 MB) — nie trzeba reinstalować całego APK (6 MB) ani klikać instalatora Androida.
// Tu: sprawdzamy manifest na GitHub Releases (bundle.json), pobieramy web-bundle.zip i podmieniamy
// paczkę przez @capgo/capacitor-updater. Wtyczka ma bezpiecznik: jeśli nowa paczka nie zgłosi
// gotowości (notifyAppReady), wraca do poprzedniej, działającej wersji.
//
// WAŻNE: działa dopiero od wersji APK, która MA tę wtyczkę. Pierwszy raz instalujesz pełny APK,
// potem aktualizacje idą OTA. Import wtyczki jest DYNAMICZNY i tylko na natywnym — web build czysty.

import { Capacitor } from "@capacitor/core";
import { fetchTimeout } from "./http";
import { currentBuild, isNewer } from "./updater";

const REPO = "Talent620/Jarvis";
const MANIFEST_URL = `https://github.com/${REPO}/releases/download/latest/bundle.json`;

export function liveUpdateSupported(): boolean {
  return Capacitor.isNativePlatform?.() === true;
}

export interface LiveManifest {
  version: string; // etykieta buildu (np. „2026-06-25 12:00")
  iso: string; // czas buildu ISO (do porównania nowości)
  url: string; // bezpośredni link do web-bundle.zip
  bundleSha256?: string; // suma kontrolna SHA-256 paczki OTA (z android-v2.yml / release.yml)
  minNativeBuild?: string; // minimalny build natywnej powłoki APK (np. zmiana pluginu Androida)
  requiresFullApk?: boolean; // gdy true — wymagane pobranie nowego APK zamiast OTA
  apkUrl?: string;
  apkSha256?: string;
}

const ALLOWED_BUNDLE_PREFIX = `https://github.com/${REPO}/releases/download/`;

export function isTrustedLiveBundleUrl(rawUrl: string): boolean {
  try {
    const u = new URL(String(rawUrl || "").trim());
    return (
      u.protocol === "https:" &&
      u.hostname === "github.com" &&
      u.href.indexOf(ALLOWED_BUNDLE_PREFIX) === 0 &&
      u.pathname.indexOf("..") === -1
    );
  } catch {
    return false;
  }
}

export interface LiveCheck {
  available: boolean;
  requiresFullApk?: boolean;
  version?: string;
  manifest?: LiveManifest;
  error?: string;
}

/** Sprawdź, czy jest nowszy web-bundle (OTA) albo wymagana aktualizacja całego APK. Tylko w aplikacji natywnej (Android/iOS). */
export async function checkLiveUpdate(): Promise<LiveCheck> {
  if (!liveUpdateSupported()) {
    return { available: false, error: "Aktualizacja błyskawiczna działa tylko w aplikacji na telefonie." };
  }
  try {
    const res = await fetchTimeout(`${MANIFEST_URL}?t=${Date.now()}`, {}, 15000);
    if (!res.ok) return { available: false, error: `Brak manifestu OTA (${res.status}).` };
    const m = (await res.json()) as LiveManifest;
    if (!m?.url || !m?.iso || !isTrustedLiveBundleUrl(m.url)) {
      return { available: false, error: "Niepoprawny lub niezaufany manifest OTA." };
    }
    const cur = currentBuild();
    const needsFullApk = Boolean(m.requiresFullApk) || Boolean(m.minNativeBuild && isNewer(cur, m.minNativeBuild));
    if (needsFullApk) {
      return {
        available: false,
        requiresFullApk: true,
        version: m.version,
        manifest: m,
      };
    }
    return { available: isNewer(cur, m.iso), version: m.version, manifest: m };
  } catch (e) {
    return { available: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const OTA_PENDING_KEY = "jarvis.ota.pendingVersion";
const OTA_FAILED_KEY = "jarvis.ota.failedVersion";

/** Pobierz i zastosuj web-bundle — przeładuje aplikację do nowej wersji (bez instalatora). */
export async function applyLiveUpdate(m: LiveManifest, opts?: { force?: boolean }): Promise<{ ok: boolean; error?: string }> {
  if (!liveUpdateSupported()) return { ok: false, error: "Tylko w aplikacji na telefonie." };
  if (!m?.url || !isTrustedLiveBundleUrl(m.url)) {
    return { ok: false, error: "Odrzucono niezaufany adres paczki OTA." };
  }
  if (!opts?.force) {
    try {
      if (localStorage.getItem(OTA_FAILED_KEY) === m.version) {
        return { ok: false, error: "Pominięto wersję OTA wycofaną wcześniej przez bezpiecznik startowy." };
      }
    } catch { /* ignore */ }
  }
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    const dlOpts: { url: string; version: string; checksum?: string } = { url: m.url, version: m.version };
    if (typeof m.bundleSha256 === "string" && /^[a-f0-9]{64}$/i.test(m.bundleSha256.trim())) {
      dlOpts.checksum = m.bundleSha256.trim().toLowerCase();
    }
    const bundle = await CapacitorUpdater.download(dlOpts);
    try { localStorage.setItem(OTA_PENDING_KEY, m.version); } catch { /* ignore */ }
    await CapacitorUpdater.set({ id: bundle.id }); // aktywuje + przeładowuje do nowej paczki
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Przywróć wbudowaną paczkę APK (Rollback OTA) w przypadku problemu po aktualizacji web-bundle. */
export async function rollbackLiveUpdateToBuiltin(): Promise<{ ok: boolean; message: string }> {
  if (!liveUpdateSupported()) {
    return { ok: false, message: "Rollback OTA jest dostępny wyłącznie w natywnej aplikacji Android/iOS." };
  }
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    await CapacitorUpdater.reset();
    try {
      localStorage.removeItem(OTA_PENDING_KEY);
    } catch {
      /* ignore */
    }
    return { ok: true, message: "Przywrócono domyślną, wbudowaną wersję aplikacji (rollback OTA)." };
  } catch (e) {
    return {
      ok: false,
      message: `Nie udało się przywrócić poprzedniej paczki OTA: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/**
 * KRYTYCZNE: po starcie potwierdza wtyczce, że bieżąca paczka DZIAŁA. Bez tego wtyczka uzna
 * paczkę za wadliwą i cofnie ją przy następnym uruchomieniu (bezpiecznik anti-brick). No-op na web.
 */
export async function notifyLiveUpdateReady(): Promise<void> {
  if (!liveUpdateSupported()) return;
  try {
    const { CapacitorUpdater } = await import("@capgo/capacitor-updater");
    await CapacitorUpdater.notifyAppReady();
    try {
      const pending = localStorage.getItem(OTA_PENDING_KEY);
      if (pending) {
        localStorage.removeItem(OTA_PENDING_KEY);
        const cur = currentBuild();
        if (cur && pending !== cur) {
          localStorage.setItem(OTA_FAILED_KEY, pending);
        } else if (cur && cur === pending) {
          localStorage.removeItem(OTA_FAILED_KEY);
        }
      }
    } catch { /* ignore */ }
  } catch {
    /* brak wtyczki / starsze APK — pomiń łagodnie */
  }
}
