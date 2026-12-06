// Wielowarstwowa tarcza odporności runtime JARVIS (Chrome 79 / ES2019 safe):
// 1) Odfiltrowuje niegroźny szum przeglądarki (AbortError / Barge-In / ResizeObserver),
//    aby nie straszyć użytkownika i nie zaśmiecać errorLogu.
// 2) Automatycznie wykrywa nieaktualne chunki po wdrożeniu nowej wersji (ChunkLoadError /
//    Failed to fetch dynamically imported module / vite:preloadError), zrzuca bazę do IDB i
//    odświeża apkę (z twardą ochroną pętli 45 s oraz trybu offline).
// 3) Daje lazyWithRetry dla leniwych ekranów oraz reset bezpiecznika dostawców AI przy serii błędów.
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { logError } from "./errorLog";
import { resetHealth } from "./autocore/health";
import { store } from "./store";

const CHUNK_RELOAD_KEY = "jarvis.chunkReloadAt";
const CHUNK_RELOAD_COOLDOWN_MS = 45_000;

function extractErrText(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (err instanceof Error) return `${err.name || ""} ${err.message || ""}`.trim();
  if (typeof err === "object") {
    const rec = err as { name?: unknown; message?: unknown };
    const name = typeof rec.name === "string" ? rec.name : "";
    const msg = typeof rec.message === "string" ? rec.message : "";
    if (name || msg) return `${name} ${msg}`.trim();
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/** Pure: niegroźny szum przeglądarki lub celowe przerwanie strumienia/barge-in. */
export function isBenignRuntimeError(err: unknown): boolean {
  const nameStr =
    typeof err === "object" && err !== null && typeof (err as { name?: unknown }).name === "string"
      ? String((err as { name: string }).name)
      : "";
  if (nameStr === "AbortError") return true;
  const txt = extractErrText(err).toLowerCase();
  if (!txt) return false;
  return (
    /aborterror|the user aborted a request|signal is aborted|bodystreambuffer was aborted/.test(txt) ||
    /resizeobserver loop limit exceeded|resizeobserver loop completed with undelivered notifications/.test(txt)
  );
}

/** Pure: błędy nieaktualnego chunku JS/CSS po aktualizacji na serwerze lub WebView. */
export function isStaleChunkError(err: unknown): boolean {
  const txt = extractErrText(err).toLowerCase();
  if (!txt) return false;
  return (
    /chunkloaderror|loading chunk\s+\S+\s+failed/.test(txt) ||
    /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/.test(txt)
  );
}

/** Zapisz stan, wyczyść Cache API i przeładuj stronę przy błędzie starego chunku (z blokadą pętli 45 s). */
export async function recoverFromStaleChunk(
  err: unknown,
  opts?: { reload?: () => void; now?: number },
): Promise<boolean> {
  if (!isStaleChunkError(err)) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  const now = opts?.now ?? Date.now();
  try {
    const prev = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (prev > 0 && now - prev < CHUNK_RELOAD_COOLDOWN_MS) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    /* sessionStorage wyłączony — bezpiecznie kontynuuj tylko w testach z podanym reload */
    if (!opts?.reload) return false;
  }

  try {
    await store.flushNow();
  } catch {
    /* ignore */
  }
  try {
    if (typeof caches !== "undefined") {
      const ks = await caches.keys();
      await Promise.all(ks.map((k) => caches.delete(k)));
    }
  } catch {
    /* ignore */
  }
  try {
    if (opts?.reload) opts.reload();
    else if (typeof location !== "undefined") location.reload();
  } catch {
    /* ignore */
  }
  return true;
}

/** Wrapper React.lazy z 2 ponowieniami przy czkawce sieci + automatycznym recoverem starego chunku. */
export function lazyWithRetry<P>(
  factory: () => Promise<{ default: ComponentType<P> }>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => {
    const delays = [250, 750];
    let lastErr: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastErr = err;
        if (isStaleChunkError(err)) {
          const reloaded = await recoverFromStaleChunk(err);
          if (reloaded) {
            return new Promise<{ default: ComponentType<P> }>(() => {});
          }
          throw err;
        }
        if (attempt < delays.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }
    throw lastErr;
  });
}

function isNetworkOrProviderNoise(err: unknown): boolean {
  const txt = extractErrText(err).toLowerCase();
  return /failed to fetch|fetch failed|networkerror|timeout|timed out|\b429\b|\b50[0234]\b|provider|rate.?limit/.test(txt);
}

/** Zainstaluj globalną tarczę błędów w oknie przeglądarki / WebView / Electrona. */
export function installGlobalFaultShield(opts?: { onSoftNotice?: (msg: string) => void }): () => void {
  if (typeof window === "undefined") return () => {};
  const recentNetErrs: number[] = [];

  const maybeResetProviders = (err: unknown) => {
    if (!isNetworkOrProviderNoise(err)) return;
    const now = Date.now();
    recentNetErrs.push(now);
    while (recentNetErrs.length && now - recentNetErrs[0] > 30_000) {
      recentNetErrs.shift();
    }
    if (recentNetErrs.length >= 3) {
      recentNetErrs.length = 0;
      try {
        resetHealth();
      } catch {
        /* ignore */
      }
    }
  };

  const onPreloadError = (e: Event) => {
    e.preventDefault();
    const payload = (e as CustomEvent).detail || (e as { payload?: unknown }).payload || new Error("vite:preloadError");
    void recoverFromStaleChunk(payload);
  };

  const onUnhandledRejection = (e: PromiseRejectionEvent) => {
    if (isBenignRuntimeError(e.reason)) {
      e.preventDefault();
      return;
    }
    if (isStaleChunkError(e.reason)) {
      e.preventDefault();
      void recoverFromStaleChunk(e.reason);
      return;
    }
    console.error("[JARVIS] nieobsłużony błąd (promise):", e.reason);
    logError("global", e.reason, "unhandledrejection");
    maybeResetProviders(e.reason);
    opts?.onSoftNotice?.("Wykryłem drobny problem w tle — obsłużyłem go, działam dalej.");
    e.preventDefault();
  };

  const onError = (e: ErrorEvent) => {
    const errVal = e.error || e.message;
    if (!errVal) return;
    if (isBenignRuntimeError(errVal)) return;
    if (isStaleChunkError(errVal)) {
      void recoverFromStaleChunk(errVal);
      return;
    }
    if (!e.error) return;
    console.error("[JARVIS] nieobsłużony błąd:", e.error);
    logError("global", e.error, "window.error");
    maybeResetProviders(e.error);
    opts?.onSoftNotice?.("Wykryłem drobny problem w tle — obsłużyłem go, działam dalej.");
  };

  window.addEventListener("vite:preloadError", onPreloadError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);
  window.addEventListener("error", onError);

  return () => {
    window.removeEventListener("vite:preloadError", onPreloadError);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
    window.removeEventListener("error", onError);
  };
}
