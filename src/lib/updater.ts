// === Aktualizacje JARVISA z GitHub (tag „latest") ===
// Sprawdza, czy na wydaniu jest NOWSZY build niż zainstalowany (__APP_BUILD__), buduje pełną
// listę instalatorów (Ubuntu AppImage/.deb, Windows .exe, Android APK Safe + OTA) oraz obsługuje
// natywne pobieranie z weryfikacją SHA256 w Electronie (z auto chmod +x dla AppImage na Ubuntu).
import { Capacitor } from "@capacitor/core";
import { fetchTimeout } from "./http";
import { desktop } from "./desktop";
import { openUrl } from "./deviceControl";

const REPO = "Talent620/Jarvis";
export type Plat = "android" | "ios" | "windows" | "linux" | "web";

const ASSET: Record<Plat, string> = { android: "jarvis.apk", ios: "JARVIS.ipa", windows: "JARVIS.exe", linux: "JARVIS.AppImage", web: "web-bundle.zip" };
const MANIFEST: Record<Plat, string> = { android: "bundle.json", ios: "ios.json", windows: "windows.json", linux: "linux.json", web: "bundle.json" };

export interface UpdateAssetItem {
  id: "ubuntu-appimage" | "ubuntu-deb" | "windows-exe" | "android-safe-apk" | "android-apk";
  label: string;
  platform: Plat;
  filename: string;
  url: string;
  size?: number;
  sha256?: string;
  recommended?: boolean;
  note: string;
}

export interface UpdateProgress {
  filename: string;
  receivedBytes: number;
  totalBytes: number;
  pct: number;
  speedBps: number;
}

export interface NativeUpdateDownloadResult {
  ok: boolean;
  filePath?: string;
  filename?: string;
  bytes?: number;
  sha256?: string;
  verifiedSha256?: boolean;
  executableSet?: boolean;
  message: string;
}

export function getLinuxInstallKind(): "appimage" | "deb" | "source" {
  const kind = desktop()?.linuxInstallKind;
  if (kind === "deb" || kind === "appimage" || kind === "source") return kind;
  return "appimage";
}

export function platform(): Plat {
  const p = Capacitor.getPlatform?.();
  if (p === "ios") return "ios";
  if (p === "android" || Capacitor.isNativePlatform?.()) return "android";
  const d = desktop();
  if (d?.platform === "linux") return "linux";
  if (d) return "windows";
  return "web";
}

export function currentBuild(): string {
  return typeof __APP_BUILD__ !== "undefined" ? __APP_BUILD__ : "";
}

/**
 * Pure: znacznik buildu (UTC, np. "2026-06-30 13:44") → czytelny czas LOKALNY użytkownika.
 * Dzięki temu „godzina aktualizacji" zgadza się z zegarem na telefonie (nie myli UTC z lokalnym).
 * Zwraca "" gdy nieparsowalne. S9-safe (bez /u, bez \p, bez lookbehind).
 */
export function buildLocalTime(appBuild: string): string {
  if (!appBuild || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(appBuild)) return "";
  const d = new Date(appBuild.slice(0, 16).replace(" ", "T") + ":00Z");
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" });
}

export function downloadUrl(p: Plat = platform()): string {
  // iOS nie ma instalowalnego pliku w wydaniach (instalacja przez App Store / sideload) —
  // kierujemy do strony wydań z instrukcją zamiast do nieistniejącego .ipa.
  if (p === "ios") return `https://github.com/${REPO}/releases/latest`;
  if (p === "linux" && getLinuxInstallKind() === "deb") {
    return `https://github.com/${REPO}/releases/download/latest/JARVIS.deb`;
  }
  return `https://github.com/${REPO}/releases/download/latest/${ASSET[p]}`;
}

export function releasePageUrl(tag = "latest"): string {
  return tag === "latest"
    ? `https://github.com/${REPO}/releases/tag/latest`
    : `https://github.com/${REPO}/releases/tag/${encodeURIComponent(tag)}`;
}

/** Czy build z wydania jest nowszy niż zainstalowany. Czysta (testowalna). */
export function isNewer(buildStr: string, assetISO: string): boolean {
  if (!buildStr || !assetISO) return false;
  const b = Date.parse(buildStr.replace(" ", "T") + ":00Z"); // „2026-06-20 00:35" → ISO UTC
  const a = Date.parse(assetISO);
  if (isNaN(b) || isNaN(a)) return false;
  return a > b + 60_000; // co najmniej minutę nowszy (margines)
}

/**
 * Starsze wydania nie miały manifestu per platforma. Sam upload instalatora trwa zwykle kilka minut,
 * więc jego updated_at nie może być porównywany 1:1 z czasem buildu (ta sama wersja wyglądałaby na
 * nowszą). Dziesięć minut zachowuje zgodność, a realne kolejne wydania nadal są wykrywane.
 */
export function isNewerLegacyAsset(buildStr: string, assetISO: string): boolean {
  if (!buildStr || !assetISO) return false;
  const b = Date.parse(buildStr.replace(" ", "T") + ":00Z");
  const a = Date.parse(assetISO);
  if (isNaN(b) || isNaN(a)) return false;
  return a > b + 10 * 60_000;
}

export interface UpdateInfo {
  current: string; // build zainstalowany
  latest: string; // build na wydaniu (skrócony)
  newer: boolean; // czy jest nowszy
  url: string; // link do pobrania (właściwy dla platformy)
  platform: Plat;
  assetAvailable: boolean; // czy właściwy instalator/paczka jest już na wydaniu
  verifiedBuild: boolean; // wersja pochodzi z manifestu tej platformy, nie z czasu uploadu
  size?: number; // rozmiar instalatora/paczki w bajtach
  sha256?: string; // suma SHA256 pliku bieżącej platformy (jeśli w manifeście)
  releaseTag?: string;
  releaseUrl?: string;
  releaseNotes?: string; // czysty tekst zmian z GitHub Releases
  downloads?: UpdateAssetItem[]; // wszystkie dostępne instalatory w wydaniu (Ubuntu/Windows/Android)
  checkedAt: number; // czas udanego sprawdzenia
}

export interface UpdateApplyResult {
  ok: boolean;
  message: string;
}

export function platformLabel(p: Plat): string {
  if (p === "windows") return "Windows";
  if (p === "linux") return "Linux";
  if (p === "android") return "Android";
  if (p === "ios") return "iPhone / iPad";
  return "Przeglądarka / PWA";
}

export function formatUpdateSize(bytes?: number): string {
  if (!bytes || bytes < 1) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Pure: zamień surowy błąd sieci/abortu na zrozumiały komunikat. */
export function humanizeUpdateError(msg: string): string {
  const m = (msg || "").toLowerCase();
  if (/abort|signal|timeout|timed out/.test(m)) return "GitHub nie odpowiedział na czas — sprawdź internet i spróbuj ponownie.";
  if (/rate.?limit|\b403\b|\b429\b/.test(m)) return "Przekroczono chwilowy limit zapytań GitHub — sprawdzę ponownie automatycznie za chwilę.";
  if (/failed to fetch|networkerror|network error|load failed|cors|ssl|dns/.test(m)) return "Brak internetu lub GitHub chwilowo niedostępny — spróbuj później.";
  return `Nie udało się sprawdzić aktualizacji: ${msg}`;
}

interface RawReleaseAsset {
  name?: string;
  updated_at?: string;
  browser_download_url?: string;
  size?: number;
}

interface PlatformManifestJson {
  iso?: string;
  version?: string;
  url?: string;
  sha256?: string;
  debUrl?: string;
  debSha256?: string;
  apkUrl?: string;
  apkSha256?: string;
}

interface ReleaseApiCache {
  etag: string;
  platform: Plat;
  savedAt: number;
  releaseJson: {
    assets?: RawReleaseAsset[];
    published_at?: string;
    html_url?: string;
    tag_name?: string;
    body?: string;
  };
  manifestJson?: PlatformManifestJson | null;
}

const RELEASE_CACHE_KEY = "jarvis.update.releaseCache.v1";

function readReleaseCache(): ReleaseApiCache | null {
  try {
    const raw = localStorage.getItem(RELEASE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const rec = parsed as Partial<ReleaseApiCache>;
    if (!rec.releaseJson || typeof rec.releaseJson !== "object") return null;
    return rec as ReleaseApiCache;
  } catch {
    return null;
  }
}

function writeReleaseCache(entry: ReleaseApiCache): void {
  try {
    localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    /* ignoruj brak localStorage lub quota */
  }
}

export function isTrustedReleaseUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h === "github.com") return u.pathname.toLowerCase().startsWith(`/${REPO.toLowerCase()}/releases/`);
    if ((import.meta as { env?: { MODE?: string } }).env?.MODE === "test" && h === "example.test") return true;
    return h === "objects.githubusercontent.com" || h === "release-assets.githubusercontent.com";
  } catch {
    return false;
  }
}

/** Pure: zbuduj czytelną listę wszystkich dostępnych instalatorów (Ubuntu/Windows/Android) z wydania. */
export function buildDownloadsCatalog(
  assets: RawReleaseAsset[],
  activePlatform: Plat,
  manifestData?: PlatformManifestJson | null,
): UpdateAssetItem[] {
  const find = (name: string) => assets.find((a) => a.name === name && isTrustedReleaseUrl(a.browser_download_url));
  const out: UpdateAssetItem[] = [];
  const deb = find("JARVIS.deb");
  const appImage = find("JARVIS.AppImage");
  const preferDeb = activePlatform === "linux" && getLinuxInstallKind() === "deb" && Boolean(deb?.browser_download_url);

  if (appImage?.browser_download_url) {
    out.push({
      id: "ubuntu-appimage",
      label: "Ubuntu / Linux (AppImage)",
      platform: "linux",
      filename: "JARVIS.AppImage",
      url: appImage.browser_download_url,
      size: appImage.size,
      sha256: activePlatform === "linux" ? manifestData?.sha256 : undefined,
      recommended: activePlatform === "linux" && !preferDeb,
      note: "Przenośny pakiet Linux — bez instalacji (w Electronie automatyczne chmod +x).",
    });
  }

  if (deb?.browser_download_url) {
    out.push({
      id: "ubuntu-deb",
      label: "Ubuntu / Debian (.deb)",
      platform: "linux",
      filename: "JARVIS.deb",
      url: deb.browser_download_url,
      size: deb.size,
      sha256: activePlatform === "linux" ? manifestData?.debSha256 : undefined,
      recommended: preferDeb,
      note: "Natywny pakiet systemowy Ubuntu (sudo apt install ./JARVIS.deb).",
    });
  }

  const exe = find("JARVIS.exe");
  if (exe?.browser_download_url) {
    out.push({
      id: "windows-exe",
      label: "Windows (.exe)",
      platform: "windows",
      filename: "JARVIS.exe",
      url: exe.browser_download_url,
      size: exe.size,
      sha256: activePlatform === "windows" ? manifestData?.sha256 : undefined,
      recommended: activePlatform === "windows",
      note: "Podpisany instalator Windows (NSIS — Dalej → Zainstaluj).",
    });
  }

  const apkSafe = find("jarvis-apex-v4.apk");
  if (apkSafe?.browser_download_url) {
    out.push({
      id: "android-safe-apk",
      label: "Android APK (Play-Protect Safe)",
      platform: "android",
      filename: "jarvis-apex-v4.apk",
      url: apkSafe.browser_download_url,
      size: apkSafe.size,
      sha256: activePlatform === "android" ? manifestData?.apkSha256 : undefined,
      recommended: activePlatform === "android",
      note: "Podpisany V1+V2+V3, instaluje się bez blokady Play Protect.",
    });
  }

  const apkStd = find("jarvis.apk");
  if (apkStd?.browser_download_url) {
    out.push({
      id: "android-apk",
      label: "Android APK (standard)",
      platform: "android",
      filename: "jarvis.apk",
      url: apkStd.browser_download_url,
      size: apkStd.size,
      recommended: activePlatform === "android" && !apkSafe,
      note: "Główny pakiet Android z usługą Dostępności + OTA.",
    });
  }

  return out;
}

/** Czy natywny downloader Electron (z paskiem postępu i SHA256) jest dostępny. */
export function nativeDesktopDownloadSupported(): boolean {
  const d = desktop();
  return Boolean(d && typeof d.downloadUpdate === "function");
}

/** Sprawdź wydanie „latest" na GitHub i porównaj z bieżącym buildem. */
export async function checkForUpdate(opts?: { force?: boolean }): Promise<UpdateInfo | { error: string }> {
  const p = platform();
  const url = `https://api.github.com/repos/${REPO}/releases/tags/latest`;
  const cached = readReleaseCache();
  const reqHeaders: Record<string, string> = { accept: "application/vnd.github+json" };
  if (!opts?.force && cached?.etag && cached.platform === p) {
    reqHeaders["If-None-Match"] = cached.etag;
  }

  // Jedna ponowna próba — na telefonie pierwszy strzał bywa ucinany (wolna sieć/abort).
  let res: Response | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetchTimeout(url, { headers: reqHeaders }, 15000);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!res) return { error: humanizeUpdateError(lastErr instanceof Error ? lastErr.message : String(lastErr)) };
  try {
    let d: ReleaseApiCache["releaseJson"] | null = null;
    let fromCache = false;
    let cachedManifest: PlatformManifestJson | null = null;
    if (res.status === 304 && cached?.releaseJson && cached.platform === p) {
      d = cached.releaseJson;
      cachedManifest = cached.manifestJson || null;
      fromCache = true;
    } else if ((res.status === 403 || res.status === 429) && cached?.releaseJson && cached.platform === p && Date.now() - cached.savedAt < 24 * 60 * 60 * 1000) {
      d = cached.releaseJson;
      cachedManifest = cached.manifestJson || null;
      fromCache = true;
    } else if (res.status === 403 || res.status === 429) {
      return { error: humanizeUpdateError(`HTTP ${res.status} rate limit`) };
    } else {
      d = await res.json().catch(() => null);
      if (!res.ok || !d) {
        if (res.status === 404) return { error: "Brak opublikowanego wydania „latest” — najnowsza wersja jeszcze się buduje. Spróbuj później." };
        return { error: `Nie udało się sprawdzić aktualizacji (HTTP ${res.status}).` };
      }
    }

    const assets: RawReleaseAsset[] = Array.isArray(d.assets) ? d.assets : [];
    if (
      p === "linux" &&
      !assets.some((a) => a.name === ASSET.linux || a.name === "JARVIS.deb") &&
      !assets.some((a) => a.name === MANIFEST.linux)
    ) {
      return { error: "W wydaniu nie ma jeszcze aktualizacji dla Linuksa." };
    }
    let latestISO = "";
    let verifiedBuild = false;
    let manifestJson: PlatformManifestJson | null = cachedManifest;
    const manifest = assets.find((a) => a.name === MANIFEST[p]);
    const manifestUrl = isTrustedReleaseUrl(manifest?.browser_download_url) ? (manifest?.browser_download_url || "") : "";

    if (fromCache && manifestJson?.iso) {
      latestISO = manifestJson.iso;
      verifiedBuild = true;
    } else if (manifestUrl) {
      const canElectronJson = Boolean(desktop()?.fetchReleaseJson && /^https:\/\/github\.com\//i.test(manifestUrl));
      const isNativeCapacitor = Capacitor.isNativePlatform?.() === true;
      const isGithubDownloadCrossOrigin =
        !isNativeCapacitor &&
        typeof window !== "undefined" &&
        /^https?:$/i.test(window.location?.protocol || "") &&
        /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//i.test(manifestUrl);
      if (canElectronJson || !isGithubDownloadCrossOrigin) {
        try {
          let mj: PlatformManifestJson | null = null;
          if (canElectronJson) {
            const jr = await desktop()!.fetchReleaseJson!(manifestUrl);
            mj = (jr?.ok && jr.data && typeof jr.data === "object" ? jr.data : null) as PlatformManifestJson | null;
          } else {
            const mr = await fetchTimeout(`${manifestUrl}?t=${Date.now()}`, { headers: { accept: "application/json" } }, 15000);
            mj = (mr.ok ? await mr.json().catch(() => null) : null) as PlatformManifestJson | null;
          }
          if (mj?.iso) {
            latestISO = mj.iso;
            verifiedBuild = true;
            manifestJson = mj;
          }
        } catch {
          /* brak/nieczytelny manifest → fallback poniżej */
        }
      }
    }

    if (!fromCache) {
      const respEtag = res.headers?.get?.("etag") || "";
      if (respEtag) {
        writeReleaseCache({
          etag: respEtag,
          platform: p,
          savedAt: Date.now(),
          releaseJson: {
            assets,
            published_at: d.published_at,
            html_url: d.html_url,
            tag_name: d.tag_name,
            body: typeof d.body === "string" ? d.body.slice(0, 2000) : undefined,
          },
          manifestJson,
        });
      }
    }

    const preferDeb = p === "linux" && getLinuxInstallKind() === "deb";
    const primaryAsset =
      p === "android"
        ? (assets.find((a) => a.name === "jarvis-apex-v4.apk") || assets.find((a) => a.name === ASSET.android))
        : preferDeb
          ? (assets.find((a) => a.name === "JARVIS.deb") || assets.find((a) => a.name === ASSET.linux))
          : assets.find((a) => a.name === ASSET[p]);
    if (!latestISO) {
      latestISO = primaryAsset?.updated_at || d.published_at || "";
    }
    const cur = currentBuild();
    const checkedAt = Date.now();
    try { localStorage.setItem("jarvis.update.lastCheck", String(checkedAt)); } catch { /* storage może być wyłączony */ }
    const downloads = buildDownloadsCatalog(assets, p, manifestJson);
    const primarySha =
      p === "android"
        ? manifestJson?.apkSha256
        : primaryAsset?.name === "JARVIS.deb"
          ? (manifestJson?.debSha256 || manifestJson?.sha256)
          : manifestJson?.sha256;
    const safePrimaryUrl = isTrustedReleaseUrl(primaryAsset?.browser_download_url) ? primaryAsset!.browser_download_url! : downloadUrl(p);
    const safeHtmlUrl = isTrustedReleaseUrl(d.html_url) ? d.html_url : releasePageUrl("latest");
    const rawBody = typeof d.body === "string" ? d.body.trim().slice(0, 2000) : "";
    return {
      current: cur || "?",
      latest: latestISO ? latestISO.slice(0, 16).replace("T", " ") : "?",
      newer: verifiedBuild ? isNewer(cur, latestISO) : isNewerLegacyAsset(cur, latestISO),
      url: p === "ios" ? downloadUrl(p) : safePrimaryUrl,
      platform: p,
      assetAvailable: p === "web" ? !!manifest : p === "ios" ? true : !!primaryAsset,
      verifiedBuild,
      size: primaryAsset?.size,
      sha256: primarySha,
      releaseTag: typeof d.tag_name === "string" ? d.tag_name : "latest",
      releaseUrl: safeHtmlUrl,
      ...(rawBody ? { releaseNotes: rawBody } : {}),
      downloads,
      checkedAt,
    };
  } catch (e) {
    return { error: humanizeUpdateError(e instanceof Error ? e.message : String(e)) };
  }
}

/** Sprawdź, czy na tym urządzeniu istnieje kopia zapasowa do natychmiastowego rollbacku (.AppImage.bak). */
export async function getDesktopRollbackStatus(): Promise<{
  available: boolean;
  targetPath?: string;
  backupPath?: string;
  backupBytes?: number;
  backupMtimeMs?: number;
}> {
  const d = desktop();
  if (!d?.getUpdateRollbackInfo) return { available: false };
  try {
    return await d.getUpdateRollbackInfo();
  } catch {
    return { available: false };
  }
}

/** Przywróć poprzednią wersję aplikacji (AppImage .bak na Linuksie lub wbudowana paczka OTA na Androidzie). */
export async function rollbackUpdateToPreviousVersion(opts: { restartNow?: boolean } = {}): Promise<UpdateApplyResult> {
  const activePlat = platform();
  if (activePlat === "android" || activePlat === "ios") {
    const { rollbackLiveUpdateToBuiltin } = await import("./liveUpdate");
    return rollbackLiveUpdateToBuiltin();
  }
  const d = desktop();
  if (!d?.rollbackDesktopUpdate) {
    return { ok: false, message: "Rollback poprzedniej wersji jest dostępny dla AppImage na Linuksie oraz Android OTA." };
  }
  try {
    const res = await d.rollbackDesktopUpdate({ restartNow: Boolean(opts.restartNow) });
    if (!res.ok) {
      return { ok: false, message: res.error || "Nie udało się przywrócić poprzedniej wersji." };
    }
    return {
      ok: true,
      message: res.restarting
        ? "Przywrócono poprzednią wersję AppImage — uruchamiam ponownie…"
        : "Przywrócono poprzednią wersję AppImage (.AppImage.bak). Uruchom ponownie aplikację, aby użyć starszej wersji.",
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Zainstaluj zweryfikowany SHA256 pakiet .deb (wyłącznie po jawnym potwierdzeniu użytkownika). */
export async function installVerifiedDebWithUserConfirmation(
  filePath: string,
  confirmedByUser: boolean,
  opts: { restartNow?: boolean } = {},
): Promise<UpdateApplyResult> {
  if (!confirmedByUser) {
    return { ok: false, message: "Instalacja pakietu .deb wymaga jawnego potwierdzenia użytkownika." };
  }
  const d = desktop();
  if (!d?.installDebUpdate) {
    return { ok: false, message: "Instalacja pakietu .deb działa wyłącznie w natywnej aplikacji desktopowej Linux/Ubuntu." };
  }
  try {
    const res = await d.installDebUpdate({
      filePath,
      confirmedByUser: true,
      restartNow: opts.restartNow ?? true,
    });
    if (!res.ok) {
      return { ok: false, message: res.error || "Nie udało się zainstalować pakietu .deb." };
    }
    if (res.deferredInTerminal) {
      return {
        ok: true,
        message: "Otwarto okno terminala w celu instalacji pakietu .deb — potwierdź hasłem sudo.",
      };
    }
    return {
      ok: true,
      message: res.restarting
        ? "Pakiet .deb zainstalowany pomyślnie — uruchamiam zaktualizowanego JARVISA…"
        : "Pakiet .deb został zweryfikowany i zainstalowany pomyślnie.",
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Zainstaluj i uruchom pobrany plik aktualizacji desktopowej (.deb z potwierdzeniem / .AppImage / .exe). */
export async function installDownloadedDesktopFile(
  filePath: string,
  opts: { filename?: string; restartNow?: boolean; skipConfirm?: boolean } = {},
): Promise<UpdateApplyResult> {
  if (!filePath) {
    return { ok: false, message: "Brak ścieżki pobranego pliku aktualizacji." };
  }
  const restartNow = opts.restartNow ?? true;
  if (/\.deb$/i.test(filePath)) {
    if (!opts.skipConfirm) {
      const confirmed =
        typeof window === "undefined"
          ? false
          : window.confirm(
              `Zainstalować zweryfikowany pakiet systemowy ${opts.filename || "JARVIS.deb"}? Wymaga systemowego okna autoryzacji (Polkit) i zrestartuje aplikację.`,
            );
      if (!confirmed) {
        return { ok: false, message: "Anulowano instalację pakietu .deb." };
      }
    }
    return installVerifiedDebWithUserConfirmation(filePath, true, { restartNow });
  }
  const d = desktop();
  if (d?.applyDesktopUpdate) {
    const r = await d.applyDesktopUpdate({ filePath, restartNow });
    if (!r.ok) {
      return { ok: false, message: r.error || "Nie udało się uruchomić pobranej aktualizacji." };
    }
    return {
      ok: true,
      message: r.mode === "appimage-inplace"
        ? (r.restarting ? "Podmieniono AppImage — uruchamiam nową wersję JARVISA…" : "Podmieniono AppImage w tle.")
        : r.restarting
          ? "Uruchamiam nową wersję JARVISA…"
          : "Uruchamiam pobrany instalator aktualizacji…",
    };
  }
  if (d?.openDownloadedUpdate) {
    const r = await d.openDownloadedUpdate(filePath);
    if (r.ok) {
      return { ok: true, message: r.restarting ? "Uruchamiam nową wersję JARVISA…" : "Uruchamiam pobrany instalator…" };
    }
    return { ok: false, message: r.error || "Nie udało się uruchomić instalatora." };
  }
  return { ok: false, message: "Brak wsparcia natywnego instalatora w tej sesji." };
}

/** Pobierz instalator natywnie w Electronie (pasek postępu + SHA256 + auto chmod +x na Ubuntu). */
export async function downloadNativeDesktopUpdate(
  url: string,
  expectedSha256?: string,
  onProgress?: (p: UpdateProgress) => void,
): Promise<NativeUpdateDownloadResult> {
  const d = desktop();
  if (!d?.downloadUpdate) {
    return { ok: false, message: "Natywne pobieranie działa wyłącznie w aplikacji desktopowej Electron." };
  }
  const off = onProgress && d.onUpdateProgress ? d.onUpdateProgress(onProgress) : null;
  try {
    const res = await d.downloadUpdate({ url, expectedSha256 });
    if (!res.ok) {
      return { ok: false, message: res.error || "Nie udało się pobrać aktualizacji." };
    }
    const extra = [
      res.verifiedSha256 ? "SHA256 zweryfikowane ✓" : "",
      res.executableSet ? "uprawnienia +x ustawione ✓" : "",
    ].filter(Boolean).join(" · ");
    return {
      ok: true,
      filePath: res.filePath,
      filename: res.filename,
      bytes: res.bytes,
      sha256: res.sha256,
      verifiedSha256: res.verifiedSha256,
      executableSet: res.executableSet,
      message: `Pobrano ${res.filename || "instalator"}${extra ? ` (${extra})` : ""}.`,
    };
  } catch (e) {
    return { ok: false, message: humanizeUpdateError(e instanceof Error ? e.message : String(e)) };
  } finally {
    if (off) off();
  }
}

/** Zastosuj aktualizację: web → wyczyść cache i odśwież; telefon/PC → otwórz pobranie. */
export async function applyUpdate(info: UpdateInfo): Promise<UpdateApplyResult> {
  if (!info.assetAvailable) {
    return { ok: false, message: "Nowa wersja jest wykryta, ale instalator jeszcze się buduje. Spróbuj ponownie za kilka minut." };
  }
  if (info.platform === "web") {
    try {
      if (typeof caches !== "undefined") { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
    } catch { /* brak Cache API — trudno */ }
    try { location.reload(); } catch { /* ignore */ }
    return { ok: true, message: "Odświeżam aplikację do najnowszej wersji." };
  }
  try {
    await openUrl(info.url);
    return { ok: true, message: info.platform === "ios" ? "Otwieram stronę najnowszego wydania." : "Pobieranie instalatora rozpoczęte." };
  } catch {
    try {
      window.open(info.url, "_blank");
      return { ok: true, message: "Pobieranie instalatora otwarte w przeglądarce." };
    } catch {
      try {
        location.href = info.url;
        return { ok: true, message: "Otwieram pobieranie instalatora." };
      } catch {
        return { ok: false, message: "Nie udało się otworzyć pobierania. Sprawdź połączenie i spróbuj ponownie." };
      }
    }
  }
}
