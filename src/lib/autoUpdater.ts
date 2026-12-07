// Autonomiczny koordynator aktualizacji JARVIS w tle (Electron AppImage/.deb/EXE, Android OTA, Web/PWA).
// Chrome 79 / ES2019 safe — brak lookbehind i Unicode property escapes.
import { dedupe } from "./resilience";
import { store } from "./store";
import { desktop } from "./desktop";
import { toast } from "./toast";
import { isSpeaking } from "./speakingState";
import {
  applyUpdate,
  buildLocalTime,
  checkForUpdate,
  downloadNativeDesktopUpdate,
  getDesktopRollbackStatus,
  nativeDesktopDownloadSupported,
  rollbackUpdateToPreviousVersion,
  type UpdateInfo,
  type UpdateProgress,
} from "./updater";
import { applyLiveUpdate, checkLiveUpdate, liveUpdateSupported, type LiveManifest } from "./liveUpdate";

export type AutoUpdaterPhase =
  | "idle"
  | "checking"
  | "downloading"
  | "staged"
  | "applied"
  | "up_to_date"
  | "error";

export interface AutoUpdaterState {
  phase: AutoUpdaterPhase;
  info: UpdateInfo | null;
  progress: UpdateProgress | null;
  stagedFilePath?: string;
  verifiedSha256?: boolean;
  sha256?: string;
  inPlaceAppImageUpdated?: boolean;
  rollbackAvailable?: boolean;
  backupPath?: string;
  requiresFullApk?: boolean;
  lastCheckedAt: number;
  lastError?: string;
  nextCheckAt: number;
}

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const VISIBILITY_STALE_MS = 15 * 60 * 1000;
const IDLE_QUIET_MS = 15_000;
const ERROR_BACKOFF_MS = [2 * 60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000];
const WEB_AUTO_RELOAD_KEY = "jarvis.webAutoReloadBuild";

let state: AutoUpdaterState = {
  phase: "idle",
  info: null,
  progress: null,
  lastCheckedAt: 0,
  nextCheckAt: 0,
};

const listeners = new Set<(s: AutoUpdaterState) => void>();
const busySources = new Set<string>();
let lastTypingAt = 0;
let errorStreak = 0;
let downloadedBuildTag = "";
let failedDownloadBuildTag = "";
let stagedOtaManifest: LiveManifest | null = null;
let notifiedBuildTag = "";
let started = false;

let startupTimer: ReturnType<typeof setTimeout> | null = null;
let intervalTimer: ReturnType<typeof setInterval> | null = null;
let idleApplyTimer: ReturnType<typeof setInterval> | null = null;
let removeDomListeners: (() => void) | null = null;

function emit(): void {
  const snap = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      /* izoluj błąd subskrybenta */
    }
  });
}

function setState(patch: Partial<AutoUpdaterState>): AutoUpdaterState {
  state = { ...state, ...patch };
  emit();
  return { ...state };
}

export function getAutoUpdaterState(): AutoUpdaterState {
  return { ...state };
}

export function subscribeAutoUpdater(fn: (s: AutoUpdaterState) => void): () => void {
  listeners.add(fn);
  try {
    fn({ ...state });
  } catch {
    /* ignore */
  }
  return () => listeners.delete(fn);
}

/** Zgłoś aktywną operację (np. LiveOverlay, strumień odpowiedzi AI), aby nie przerywać pracy użytkownika. */
export function setUpdateActivityBusy(source: string, busy: boolean): void {
  const key = String(source || "").trim();
  if (!key) return;
  if (busy) busySources.add(key);
  else busySources.delete(key);
}

/** Pure/stateful check: czy JARVIS jest w bezczynności i może bezpiecznie zastosować oczekującą aktualizację. */
export function isJarvisIdleForUpdate(now = Date.now()): boolean {
  if (busySources.size > 0) return false;
  try {
    if (isSpeaking()) return false;
  } catch {
    /* ignore */
  }
  if (lastTypingAt > 0 && now - lastTypingAt < IDLE_QUIET_MS) return false;
  return true;
}

function toastOnceForBuild(buildTag: string, msg: string, action?: { label: string; onClick: () => void }): void {
  if (buildTag && notifiedBuildTag === buildTag) return;
  notifiedBuildTag = buildTag || String(Date.now());
  toast(msg, action);
}

async function refreshRollbackAvailability(): Promise<void> {
  const rb = await getDesktopRollbackStatus().catch(() => ({ available: false, backupPath: "" }));
  if (rb.available || state.rollbackAvailable) {
    setState({ rollbackAvailable: rb.available, backupPath: rb.backupPath || undefined });
  }
}

export async function rollbackPreviousVersionNow(restartNow = false): Promise<{ ok: boolean; message: string }> {
  const res = await rollbackUpdateToPreviousVersion({ restartNow });
  if (res.ok) {
    await refreshRollbackAvailability();
  }
  return res;
}

async function tryFinalizePendingIdleUpdate(): Promise<void> {
  if (state.phase !== "staged") return;
  // W trybach "notify" oraz "stage" NIE stosujemy aktualizacji bez kliknięcia użytkownika!
  if (store.settings.autoUpdate === false || store.settings.autoUpdateMode !== "auto") return;
  if (!isJarvisIdleForUpdate()) return;

  if (liveUpdateSupported() && stagedOtaManifest) {
    try {
      await store.flushNow();
    } catch {
      /* ignore */
    }
    const applied = await applyLiveUpdate(stagedOtaManifest);
    if (applied.ok) {
      stagedOtaManifest = null;
      setState({ phase: "applied", lastError: undefined });
    }
    return;
  }

  const info = state.info;
  if (info && info.platform === "web" && info.newer && info.assetAvailable) {
    try {
      if (sessionStorage.getItem(WEB_AUTO_RELOAD_KEY) === info.latest) return;
      sessionStorage.setItem(WEB_AUTO_RELOAD_KEY, info.latest);
    } catch {
      return;
    }
    try {
      await store.flushNow();
    } catch {
      /* ignore */
    }
    setState({ phase: "applied", lastError: undefined });
    await applyUpdate(info);
  }
}

/** Zastosuj ręcznie gotową / pobraną w tle aktualizację natychmiast po kliknięciu użytkownika. */
export async function applyStagedUpdateNow(): Promise<{ ok: boolean; message: string }> {
  try {
    await store.flushNow();
  } catch {
    /* ignore */
  }

  if (liveUpdateSupported() && stagedOtaManifest) {
    const r = await applyLiveUpdate(stagedOtaManifest, { force: true });
    if (r.ok) {
      setState({ phase: "applied", lastError: undefined });
      return { ok: true, message: "Aktualizacja OTA zastosowana — przeładowuję JARVISA." };
    }
    setState({ phase: "error", lastError: r.error || "Błąd aktualizacji OTA." });
    return { ok: false, message: r.error || "Nie udało się zastosować aktualizacji OTA." };
  }

  const staged = state.stagedFilePath;
  const d = desktop();
  if (staged && d) {
    if (typeof d.applyDesktopUpdate === "function") {
      const r = await d.applyDesktopUpdate({ filePath: staged, restartNow: true });
      if (r.ok) {
        setState({ phase: "applied", lastError: undefined });
        return {
          ok: true,
          message: r.mode === "appimage-inplace"
            ? "Podmieniono AppImage — uruchamiam nową wersję JARVISA…"
            : "Uruchamiam pobrany instalator aktualizacji…",
        };
      }
      setState({ phase: "error", lastError: r.error || "Nie udało się zastosować aktualizacji." });
      return { ok: false, message: r.error || "Nie udało się uruchomić pobranej aktualizacji." };
    }
    if (typeof d.openDownloadedUpdate === "function") {
      const r = await d.openDownloadedUpdate(staged);
      if (r.ok) {
        setState({ phase: "applied", lastError: undefined });
        return { ok: true, message: "Uruchamiam pobrany instalator…" };
      }
      return { ok: false, message: r.error || "Nie udało się uruchomić instalatora." };
    }
  }

  if (state.info) {
    const r = await applyUpdate(state.info);
    if (r.ok) setState({ phase: "applied", lastError: undefined });
    return r;
  }
  return { ok: false, message: "Brak gotowej aktualizacji do zastosowania." };
}

/** Pojedynczy cykl automatycznego sprawdzania i pobierania/wdrażania aktualizacji. */
export async function runAutoUpdateCycle(opts?: { manual?: boolean; force?: boolean }): Promise<AutoUpdaterState> {
  if (!opts?.manual && store.settings.autoUpdate === false) {
    return getAutoUpdaterState();
  }
  return dedupe("jarvis:auto-update-cycle", async () => {
    setState({ phase: "checking", lastError: undefined });
    const res = await checkForUpdate({ force: opts?.force });
    if ("error" in res) {
      const idx = Math.min(errorStreak, ERROR_BACKOFF_MS.length - 1);
      errorStreak++;
      return setState({
        phase: "error",
        lastError: res.error,
        lastCheckedAt: Date.now(),
        nextCheckAt: Date.now() + ERROR_BACKOFF_MS[idx],
      });
    }

    errorStreak = 0;
    const nextCheckAt = Date.now() + CHECK_INTERVAL_MS;
    if (!res.newer || !res.assetAvailable) {
      return setState({
        phase: "up_to_date",
        info: res,
        progress: null,
        lastError: undefined,
        lastCheckedAt: res.checkedAt,
        nextCheckAt,
      });
    }

    setState({
      info: res,
      lastCheckedAt: res.checkedAt,
      nextCheckAt,
      lastError: undefined,
    });

    if (!opts?.manual && store.settings.autoUpdate === false) {
      return getAutoUpdaterState();
    }

    // 1) Android / iOS Capacitor (błyskawiczne OTA lub pełny APK przy zmianach natywnych)
    if (liveUpdateSupported()) {
      const chk = await checkLiveUpdate();
      if (chk.requiresFullApk) {
        setState({ phase: "staged", requiresFullApk: true, verifiedSha256: Boolean(res.sha256), sha256: res.sha256 });
        toastOnceForBuild(
          res.latest,
          `📦 Nowa wersja wymaga pełnego instalatora APK (${buildLocalTime(res.latest) || res.latest})`,
          { label: "Pobierz APK", onClick: () => void applyStagedUpdateNow() },
        );
        return getAutoUpdaterState();
      }
      if (chk.available && chk.manifest) {
        stagedOtaManifest = chk.manifest;
        setState({ requiresFullApk: false });
        if (store.settings.autoUpdateMode === "auto" && isJarvisIdleForUpdate()) {
          try {
            await store.flushNow();
          } catch {
            /* ignore */
          }
          const applied = await applyLiveUpdate(chk.manifest, { force: opts?.manual });
          if (applied.ok) {
            stagedOtaManifest = null;
            return setState({ phase: "applied", lastError: undefined });
          }
          return setState({ phase: "error", lastError: applied.error || "Błąd aktualizacji OTA." });
        }
        toastOnceForBuild(
          res.latest,
          `🎉 Dostępna aktualizacja OTA (${buildLocalTime(res.latest) || res.latest})`,
          { label: "Aktualizuj", onClick: () => void applyStagedUpdateNow() },
        );
        return setState({ phase: "staged" });
      }
      toastOnceForBuild(
        res.latest,
        `🎉 Jest nowsza wersja JARVISA (${buildLocalTime(res.latest) || res.latest})`,
      );
      return setState({ phase: "staged" });
    }

    // 2) Desktop Electron (Linux .AppImage/.deb lub Windows .exe)
    if (nativeDesktopDownloadSupported()) {
      if (
        state.stagedFilePath &&
        downloadedBuildTag === res.latest
      ) {
        await refreshRollbackAvailability();
        return setState({ phase: "staged" });
      }
      if (!opts?.force && failedDownloadBuildTag === res.latest) {
        return getAutoUpdaterState();
      }
      setState({
        phase: "downloading",
        progress: {
          filename: res.platform === "linux" ? "JARVIS.AppImage" : "JARVIS.exe",
          receivedBytes: 0,
          totalBytes: res.size || 0,
          pct: 0,
          speedBps: 0,
        },
      });
      const dl = await downloadNativeDesktopUpdate(res.url, res.sha256, (p) => {
        setState({ phase: "downloading", progress: p });
      });
      if (!dl.ok || !dl.filePath) {
        failedDownloadBuildTag = res.latest;
        return setState({
          phase: "error",
          progress: null,
          verifiedSha256: false,
          lastError: dl.message || "Nie udało się pobrać aktualizacji w tle.",
        });
      }

      downloadedBuildTag = res.latest;
      failedDownloadBuildTag = "";
      let inPlaceDone = false;
      const d = desktop();
      if (
        res.platform === "linux" &&
        /\.AppImage$/i.test(dl.filename || dl.filePath) &&
        store.settings.autoUpdateMode === "auto" &&
        typeof d?.applyDesktopUpdate === "function"
      ) {
        const applied = await d.applyDesktopUpdate({ filePath: dl.filePath, restartNow: false });
        if (applied.ok && applied.mode === "appimage-inplace") {
          inPlaceDone = true;
        }
      }

      await refreshRollbackAvailability();

      setState({
        phase: "staged",
        progress: null,
        stagedFilePath: dl.filePath,
        verifiedSha256: Boolean(dl.verifiedSha256),
        sha256: dl.sha256,
        inPlaceAppImageUpdated: inPlaceDone,
        lastError: undefined,
      });

      if (inPlaceDone) {
        toastOnceForBuild(
          res.latest,
          "✨ Aktualizacja JARVISA zainstalowana w tle — uruchom ponownie, kiedy będziesz gotowy",
          { label: "Uruchom teraz", onClick: () => void applyStagedUpdateNow() },
        );
      } else {
        toastOnceForBuild(
          res.latest,
          `⬇ Pobrano i zweryfikowano aktualizację JARVISA (${buildLocalTime(res.latest) || res.latest})`,
          { label: "Zainstaluj teraz", onClick: () => void applyStagedUpdateNow() },
        );
      }
      return getAutoUpdaterState();
    }

    // 3) Web / PWA
    if (res.platform === "web") {
      let alreadyReloaded = false;
      try {
        alreadyReloaded = sessionStorage.getItem(WEB_AUTO_RELOAD_KEY) === res.latest;
      } catch {
        alreadyReloaded = false;
      }
      if (alreadyReloaded) {
        return setState({ phase: "up_to_date" });
      }
      if (store.settings.autoUpdateMode === "auto" && isJarvisIdleForUpdate()) {
        try {
          sessionStorage.setItem(WEB_AUTO_RELOAD_KEY, res.latest);
        } catch {
          /* ignore */
        }
        try {
          await store.flushNow();
        } catch {
          /* ignore */
        }
        setState({ phase: "applied", lastError: undefined });
        await applyUpdate(res);
        return getAutoUpdaterState();
      }
      setState({ phase: "staged" });
      toastOnceForBuild(
        res.latest,
        `🎉 Dostępna nowsza wersja JARVISA (${buildLocalTime(res.latest) || res.latest})`,
        { label: "Odśwież teraz", onClick: () => void applyStagedUpdateNow() },
      );
      return getAutoUpdaterState();
    }

    return setState({ phase: "staged" });
  });
}

/** Zatrzymaj pętlę auto-aktualizacji i posprzątaj listenery (m.in. dla testów/HMR). */
export function stopAutoUpdater(): void {
  started = false;
  if (startupTimer !== null) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (intervalTimer !== null) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
  if (idleApplyTimer !== null) {
    clearInterval(idleApplyTimer);
    idleApplyTimer = null;
  }
  if (removeDomListeners) {
    removeDomListeners();
    removeDomListeners = null;
  }
}

/** Uruchom autonomicznego koordynatora auto-aktualizacji (idempotentne). */
export function startAutoUpdater(): () => void {
  if (started) return stopAutoUpdater;
  started = true;

  if (typeof window !== "undefined") {
    const onInputOrKey = (e: Event) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) {
        lastTypingAt = Date.now();
      }
    };
    const onOnline = () => {
      if (store.settings.autoUpdate !== false) {
        void runAutoUpdateCycle();
      }
    };
    const onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        if (Date.now() - state.lastCheckedAt > VISIBILITY_STALE_MS && store.settings.autoUpdate !== false) {
          void runAutoUpdateCycle();
        }
      }
    };
    window.addEventListener("keydown", onInputOrKey, { capture: true, passive: true });
    window.addEventListener("input", onInputOrKey, { capture: true, passive: true });
    window.addEventListener("online", onOnline);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

    removeDomListeners = () => {
      window.removeEventListener("keydown", onInputOrKey, true);
      window.removeEventListener("input", onInputOrKey, true);
      window.removeEventListener("online", onOnline);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  startupTimer = setTimeout(() => {
    startupTimer = null;
    if (started) void runAutoUpdateCycle();
  }, 6000);

  intervalTimer = setInterval(() => {
    if (started) void runAutoUpdateCycle();
  }, CHECK_INTERVAL_MS);

  idleApplyTimer = setInterval(() => {
    if (started) void tryFinalizePendingIdleUpdate();
  }, 15_000);

  return stopAutoUpdater;
}

/** Reset wewnętrznego stanu koordynatora (wyłącznie dla testów jednostkowych). */
export function __resetAutoUpdaterForTests(): void {
  stopAutoUpdater();
  busySources.clear();
  lastTypingAt = 0;
  errorStreak = 0;
  downloadedBuildTag = "";
  failedDownloadBuildTag = "";
  stagedOtaManifest = null;
  notifiedBuildTag = "";
  state = {
    phase: "idle",
    info: null,
    progress: null,
    lastCheckedAt: 0,
    nextCheckAt: 0,
  };
}
