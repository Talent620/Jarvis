// fetch z twardym limitem czasu (AbortController). Publiczne API (pogoda, kursy)
// potrafią wisieć — bez tego zapytanie blokowałoby się do ~2 min (default przeglądarki),
// zamrażając np. poranny briefing. Przy przekroczeniu czasu rzuca, jak zwykły błąd sieci.
// Nagłówek tokenu aplikacji do BFF — wysyłany TYLKO przez proxy, gdy build podał
// VITE_APP_TOKEN (musi zgadzać się z sekretem APP_TOKEN workera). Puste = brak nagłówka.
export function appTokenHeader(): Record<string, string> {
  try {
    const t = (import.meta as { env?: Record<string, string> }).env?.VITE_APP_TOKEN?.trim();
    return t ? { "x-app-token": t } : {};
  } catch {
    return {};
  }
}

export interface LinkedAbort {
  signal: AbortSignal;
  clearTimeoutOnly: () => void;
  dispose: () => void;
}

export function createLinkedAbort(extSignal?: AbortSignal, ms = 8000): LinkedAbort {
  const ctrl = new AbortController();
  const onExtAbort = () => ctrl.abort(extSignal?.reason);
  if (extSignal?.aborted) {
    ctrl.abort(extSignal.reason);
  } else if (extSignal) {
    extSignal.addEventListener("abort", onExtAbort, { once: true });
  }
  let timer: ReturnType<typeof setTimeout> | null = !ctrl.signal.aborted && ms > 0 ? setTimeout(() => ctrl.abort(), ms) : null;
  const clearTimeoutOnly = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const dispose = () => {
    clearTimeoutOnly();
    extSignal?.removeEventListener("abort", onExtAbort);
  };
  return { signal: ctrl.signal, clearTimeoutOnly, dispose };
}

export async function fetchTimeout(url: string, opts: RequestInit = {}, ms = 8000): Promise<Response> {
  const linked = createLinkedAbort(opts.signal ?? undefined, ms);
  try {
    return await fetch(url, { ...opts, signal: linked.signal });
  } finally {
    linked.dispose();
  }
}

export interface ConnectTimeoutInit extends RequestInit {
  connectTimeoutMs?: number;
  totalTimeoutMs?: number;
}

/**
 * fetch z osobnym limitem nawiązania połączenia / odebrania nagłówków HTTP (`connectTimeoutMs`).
 * Gdy nagłówki nie wrócą w zadanym czasie, natychmiast przerywa żądanie z błędem `ETIMEDOUT`.
 * Po odebraniu nagłówków czyści timer połączenia, aby nie urywać późniejszego czytania strumienia.
 */
export async function fetchWithConnectTimeout(
  url: string,
  init: ConnectTimeoutInit = {},
  defaultTotalMs = 120_000,
): Promise<Response> {
  const { connectTimeoutMs, totalTimeoutMs, signal: extSignal, ...rest } = init;
  const connectMs = typeof connectTimeoutMs === "number" && connectTimeoutMs > 0
    ? connectTimeoutMs
    : typeof totalTimeoutMs === "number" && totalTimeoutMs > 0
      ? totalTimeoutMs
      : defaultTotalMs;
  const ctrl = new AbortController();
  const onExtAbort = () => ctrl.abort(extSignal?.reason);
  if (extSignal?.aborted) {
    ctrl.abort(extSignal.reason);
  } else if (extSignal) {
    extSignal.addEventListener("abort", onExtAbort, { once: true });
  }
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = !ctrl.signal.aborted && connectMs > 0
    ? setTimeout(() => {
        timedOut = true;
        ctrl.abort(new Error(`Connect timeout after ${connectMs}ms (ETIMEDOUT)`));
      }, connectMs)
    : null;
  try {
    const res = await fetch(url, { ...rest, signal: ctrl.signal });
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    return res;
  } catch (err) {
    if (timedOut && !extSignal?.aborted) {
      const e = new Error(`Connect timeout after ${connectMs}ms (ETIMEDOUT)`) as Error & { code?: string };
      e.code = "ETIMEDOUT";
      throw e;
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
    extSignal?.removeEventListener("abort", onExtAbort);
  }
}

/**
 * Czyta kolejny chunk ze strumienia SSE z limitem bezczynności (`idleMs`).
 * Zapobiega wiecznemu zawieszeniu przy zerwanym tunelu Cloudflare/ngrok bez TCP FIN.
 */
export async function readChunkWithIdleTimeout<T>(
  reader: ReadableStreamDefaultReader<T>,
  idleMs = 30_000,
  signal?: AbortSignal,
): Promise<ReadableStreamReadResult<T>> {
  if (signal?.aborted) throw new Error("aborted");
  if (!(idleMs > 0)) return reader.read();

  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;
  try {
    return await new Promise<ReadableStreamReadResult<T>>((resolve, reject) => {
      let settled = false;
      const doneResolve = (val: ReadableStreamReadResult<T>) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      const doneReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      onAbort = () => {
        void Promise.resolve(reader.cancel?.()).catch(() => {});
        doneReject(new Error("aborted"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(() => {
        void Promise.resolve(reader.cancel?.()).catch(() => {});
        const e = new Error(`Stream stalled after ${idleMs}ms (ETIMEDOUT)`) as Error & { code?: string };
        e.code = "ETIMEDOUT";
        doneReject(e);
      }, idleMs);
      reader.read().then(doneResolve, doneReject);
    });
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}

