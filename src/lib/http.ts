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
