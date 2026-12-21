/**
 * JARVIS 7.0 — Prawdziwy globalny Tryb Incognito (WYŁĄCZNIE w pamięci RAM).
 *
 * - ZERO zapisu stanu do localStorage, SQLite ani Dysku Google.
 * - Gdy aktywny: blokuje ekstrakcję wspomnień, zapisy tur w live-voice/server.mjs,
 *   zapisywanie historii czatu, lekcji stylu i decyzji Szefa.
 * - Po wyłączeniu lub restarcie aplikacji nie zostaje żaden ślad.
 * - 100% ES2019 safe (brak lookbehind, brak klas Unicode regex, brak replaceAll).
 */

type IncognitoListener = (active: boolean) => void;

let incognitoActive = false;
const listeners = new Set<IncognitoListener>();

function notify(): void {
  listeners.forEach((fn) => {
    try {
      fn(incognitoActive);
    } catch {
      /* ignore listener errors */
    }
  });
}

export function isIncognitoActive(): boolean {
  return incognitoActive;
}

export function setIncognitoActive(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (next === incognitoActive) return incognitoActive;
  incognitoActive = next;
  notify();
  return incognitoActive;
}

export function toggleIncognitoActive(): boolean {
  return setIncognitoActive(!incognitoActive);
}

export function subscribeIncognito(listener: IncognitoListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
