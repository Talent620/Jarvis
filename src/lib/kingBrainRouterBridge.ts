// === ETAP 3: Wspolny most routera mozgu (4 tryby Forge + Retry-After + idempotencja narzedzi) ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero Unicode property escapes.

export type KingBrainMode = "FREE_LOCK" | "LOCAL_ONLY" | "SUBSCRIPTION" | "HYBRID";

export const KING_BRAIN_MODES: Array<{ id: KingBrainMode; labelPl: string; allowCloud: boolean; allowPaid: boolean }> = [
  { id: "FREE_LOCK", labelPl: "Za darmo (0 zł)", allowCloud: true, allowPaid: false },
  { id: "LOCAL_ONLY", labelPl: "Tylko mój komputer", allowCloud: false, allowPaid: false },
  { id: "SUBSCRIPTION", labelPl: "Moje abonamenty", allowCloud: true, allowPaid: false },
  { id: "HYBRID", labelPl: "Darmowe + płatny zapas", allowCloud: true, allowPaid: true },
];

export function parseRetryAfterMs(headerVal: string | null | undefined, nowMs = Date.now()): number {
  const raw = String(headerVal || "").trim();
  if (!raw) return 0;
  const sec = Number(raw);
  if (Number.isFinite(sec) && sec > 0) return Math.min(3_600_000, Math.round(sec * 1000));
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed) && parsed > nowMs) return Math.min(3_600_000, parsed - nowMs);
  return 0;
}

export function createTurnToolIdempotencyGuard() {
  const seen = new Set<string>();
  return {
    tryClaim(toolName: string, argsDigest: string): boolean {
      const key = `${String(toolName || "")}::${String(argsDigest || "")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    size(): number {
      return seen.size;
    },
  };
}

export function isLocalityBlockedError(msg: string): boolean {
  return /LOCALITY_BLOCKED/i.test(String(msg || ""));
}

export async function runFailoverWithRetryAfter<T>(
  candidates: Array<{
    id: string;
    run: (signal: AbortSignal) => Promise<T>;
  }>,
  opts?: {
    externalSignal?: AbortSignal;
    perAttemptTimeoutMs?: number;
    onSwitchPl?: (msg: string) => void;
  },
): Promise<{
  ok: boolean;
  providerId: string | null;
  value?: T;
  attempts: number;
  maxRetryAfterMs: number;
  errorPl?: string;
}> {
  let maxRetryAfterMs = 0;
  let attempts = 0;
  for (let i = 0; i < candidates.length; i += 1) {
    if (opts?.externalSignal?.aborted) {
      return { ok: false, providerId: null, attempts, maxRetryAfterMs, errorPl: "Przerwano przez użytkownika." };
    }
    const cand = candidates[i];
    attempts += 1;
    const ctrl = new AbortController();
    const timer = opts?.perAttemptTimeoutMs
      ? setTimeout(() => ctrl.abort(), Math.max(20, opts.perAttemptTimeoutMs))
      : null;
    const onExt = () => ctrl.abort();
    if (opts?.externalSignal) opts.externalSignal.addEventListener("abort", onExt, { once: true });
    try {
      const value = await cand.run(ctrl.signal);
      return { ok: true, providerId: cand.id, value, attempts, maxRetryAfterMs };
    } catch (err) {
      const eObj = err as { retryAfter?: string; message?: string };
      const ra = parseRetryAfterMs(eObj?.retryAfter);
      if (ra > maxRetryAfterMs) maxRetryAfterMs = ra;
      if (i < candidates.length - 1 && opts?.onSwitchPl) {
        opts.onSwitchPl(`${cand.id} nie odpowiedział — przełączam na ${candidates[i + 1].id}.`);
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (opts?.externalSignal) opts.externalSignal.removeEventListener("abort", onExt);
    }
  }
  return {
    ok: false,
    providerId: null,
    attempts,
    maxRetryAfterMs,
    errorPl: "Żaden z dostępnych modeli nie odpowiedział. Sprawdź połączenie lub odczekaj odnowienie limitu.",
  };
}
