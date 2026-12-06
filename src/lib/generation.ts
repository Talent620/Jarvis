// Strażnik generowania — pozwala bezpiecznie „zatrzymać" odpowiedź JARVIS-a.
// Każdej generacji nadajemy rosnący token oraz AbortController. Gdy użytkownik kliknie Stop
// (albo wyśle coś nowego), token się zmienia i sygnał jest natychmiast przerywany.

let current = 0;
let controller: AbortController | null = null;

/** Rozpocznij nową generację — zwraca jej token i tworzy świeży AbortController. */
export function startGeneration(): number {
  controller?.abort();
  controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  return ++current;
}

/** Anuluj bieżącą generację (Stop) — każdy wcześniejszy token przestaje być aktualny. */
export function cancelGeneration(): void {
  controller?.abort();
  controller = null;
  current++;
}

/** Zwraca AbortSignal dla aktualnego tokenu (lub już przerwany sygnał dla starego tokenu). */
export function generationSignal(token: number): AbortSignal | undefined {
  if (typeof AbortController === "undefined") return undefined;
  if (token === current && controller) return controller.signal;
  const expired = new AbortController();
  expired.abort();
  return expired.signal;
}

/** Czy token nadal opisuje aktualną generację (czyli wynik wolno pokazać). */
export function isCurrent(token: number): boolean {
  return token === current;
}

/** Reset (do testów). */
export function resetGeneration(): void {
  controller?.abort();
  controller = null;
  current = 0;
}
