/**
 * githubReleaseUpdater.ts — Wbudowany mechanizm sprawdzania i pobierania wydań JARVIS Android APK
 * bezpośrednio z GitHub Releases (`Talent620/Jarvis`).
 *
 * ES2019 / Chrome 79 (Samsung S9) safe — zero regex lookbehindów i `\p{...}`.
 */

import { AppLauncher } from "@capacitor/app-launcher";
import { Capacitor } from "@capacitor/core";
import { desktop } from "./desktop";
import { JARVIS_VERSION } from "./selfManifest";

export const GITHUB_LATEST_RELEASE_API = "https://api.github.com/repos/Talent620/Jarvis/releases/latest";
export const GITHUB_RELEASES_PAGE = "https://github.com/Talent620/Jarvis/releases";

export interface GithubApkReleaseInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseUrl: string;
  apkName: string;
  apkUrl: string;
  apkSizeBytes: number;
  updateAvailable: boolean;
  offline: boolean;
  error?: string;
  checkedAt: number;
}

export function parseSemverTuple(raw: string): [number, number, number] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(raw || ""));
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Zwraca > 0 gdy `a > b`, 0 gdy równe, < 0 gdy `a < b`. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverTuple(a);
  const pb = parseSemverTuple(b);
  if (!pa || !pb) return String(a).localeCompare(String(b));
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export async function checkGithubApkUpdate(opts: {
  currentVersion?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
} = {}): Promise<GithubApkReleaseInfo> {
  const currentVersion = String(opts.currentVersion || JARVIS_VERSION).trim();
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = Math.max(1500, opts.timeoutMs ?? 6000);
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  const now = Date.now();

  try {
    const res = await fetchImpl(GITHUB_LATEST_RELEASE_API, {
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
      signal: ctrl?.signal,
    });
    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        tagName: "",
        releaseUrl: GITHUB_RELEASES_PAGE,
        apkName: "",
        apkUrl: "",
        apkSizeBytes: 0,
        updateAvailable: false,
        offline: res.status === 0,
        error: `GitHub API zwróciło HTTP ${res.status}.`,
        checkedAt: now,
      };
    }

    const data = (await res.json().catch(() => null)) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    } | null;

    if (!data || typeof data !== "object") {
      return {
        currentVersion,
        latestVersion: currentVersion,
        tagName: "",
        releaseUrl: GITHUB_RELEASES_PAGE,
        apkName: "",
        apkUrl: "",
        apkSizeBytes: 0,
        updateAvailable: false,
        offline: false,
        error: "Niepoprawna odpowiedź GitHub Releases API.",
        checkedAt: now,
      };
    }

    const tagName = String(data.tag_name || data.name || "").trim();
    const parsedTag = parseSemverTuple(tagName) || parseSemverTuple(String(data.name || ""));
    const latestVersion = parsedTag ? `${parsedTag[0]}.${parsedTag[1]}.${parsedTag[2]}` : currentVersion;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const apkAsset = assets.find((a) => /\.apk$/i.test(String(a?.name || ""))) || null;
    const apkUrl = String(apkAsset?.browser_download_url || "");
    const releaseUrl = String(data.html_url || GITHUB_RELEASES_PAGE);
    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0 && Boolean(apkUrl || releaseUrl);

    return {
      currentVersion,
      latestVersion,
      tagName,
      releaseUrl,
      apkName: String(apkAsset?.name || ""),
      apkUrl,
      apkSizeBytes: Number(apkAsset?.size || 0),
      updateAvailable,
      offline: false,
      checkedAt: now,
    };
  } catch (e) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      tagName: "",
      releaseUrl: GITHUB_RELEASES_PAGE,
      apkName: "",
      apkUrl: "",
      apkSizeBytes: 0,
      updateAvailable: false,
      offline: true,
      error: e instanceof Error ? e.message : "Brak połączenia z GitHub.",
      checkedAt: now,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function openLatestApkDownload(url?: string): Promise<{ ok: boolean; url: string }> {
  const target = String(url || "").trim() || GITHUB_RELEASES_PAGE;
  if (!/^https:\/\//i.test(target)) {
    return { ok: false, url: GITHUB_RELEASES_PAGE };
  }
  try {
    if (typeof Capacitor?.isNativePlatform === "function" && Capacitor.isNativePlatform()) {
      await AppLauncher.openUrl({ url: target });
      return { ok: true, url: target };
    }
  } catch {
    /* fallback below */
  }
  const d = desktop();
  if (d?.open) {
    try {
      await d.open(target);
      return { ok: true, url: target };
    } catch {
      /* fallback below */
    }
  }
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open(target, "_blank", "noopener,noreferrer");
    return { ok: true, url: target };
  }
  return { ok: false, url: target };
}
