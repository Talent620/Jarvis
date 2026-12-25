/**
 * JARVIS 7.0 — Nieblokujące Okno Łaski (Grace Window 10 s)
 *
 * Zamiast zatrzymywać użytkownika popupem "Czy zatwierdzasz?", w trybie UNRESTRICTED
 * akcje zewnętrzne (SMS, mail, połączenie telefoniczne, zasilanie pulpitu) startują
 * dyskretne odliczanie w rogu ekranu: użytkownik nic nie musi klikać, żeby poszło,
 * a reaguje WYŁĄCZNIE wtedy, gdy chce przerwać ("[Zatrzymaj]" albo głosowe "stop").
 *
 * Gdy brak zarejestrowanych słuchaczy UI (np. środowisko testowe / headless) lub czas <= 0,
 * bramka natychmiast przepuszcza akcję ({ allowed: true, reason: "bypass" }).
 *
 * 100% zgodność ES2019 (Chrome 79 / Samsung S9).
 */

export const GRACE_WINDOW_OUTBOUND_TOOLS = new Set<string>([
  "gmail_send",
  "gmail_reply",
  "send_test_email",
  "send_offers_all",
  "salesos_email",
  "salesos_flush_emails",
  "send_sms",
  "text_contact",
  "make_call",
  "call_contact",
  "desktop_power",
]);

export interface GraceWindowItem {
  id: string;
  tool: string;
  label: string;
  summary: string;
  startedAt: number;
  expiresAt: number;
  totalMs: number;
  remainingMs: number;
}

export interface GraceWindowDecision {
  allowed: boolean;
  reason: "bypass" | "elapsed" | "cancelled" | "confirmed_early";
  id?: string;
}

type GraceListener = (items: GraceWindowItem[]) => void;

interface ActiveGraceEntry {
  item: GraceWindowItem;
  timer: ReturnType<typeof setInterval> | null;
  resolve: (decision: GraceWindowDecision) => void;
  settled: boolean;
}

const TOOL_LABELS: Record<string, string> = {
  gmail_send: "Wysyłam e-mail",
  gmail_reply: "Wysyłam odpowiedź e-mail",
  send_test_email: "Wysyłam testowy e-mail",
  send_offers_all: "Wysyłam oferty e-mail",
  salesos_email: "Wysyłam e-mail SalesOS",
  salesos_flush_emails: "Wysyłam kolejkę e-maili",
  send_sms: "Wysyłam SMS",
  text_contact: "Wysyłam wiadomość SMS",
  make_call: "Dzwonię",
  call_contact: "Dzwonię do kontaktu",
  desktop_power: "Akcja zasilania systemu",
};

const listeners = new Set<GraceListener>();
const activeEntries = new Map<string, ActiveGraceEntry>();
let seqCounter = 0;

function formatSummary(tool: string, input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return typeof input === "string" ? input.slice(0, 90) : tool;
  }
  const rec = input as Record<string, unknown>;
  const target = String(rec.to || rec.contact || rec.number || rec.phone || rec.target || rec.action || "").trim();
  const body = String(rec.subject || rec.body || rec.message || rec.text || "").trim();
  if (target && body) {
    return `${target}: ${body}`.slice(0, 90);
  }
  if (target) return target.slice(0, 90);
  if (body) return body.slice(0, 90);
  return tool;
}

function snapshotItems(now = Date.now()): GraceWindowItem[] {
  const out: GraceWindowItem[] = [];
  activeEntries.forEach((entry) => {
    out.push({
      id: entry.item.id,
      tool: entry.item.tool,
      label: entry.item.label,
      summary: entry.item.summary,
      startedAt: entry.item.startedAt,
      expiresAt: entry.item.expiresAt,
      totalMs: entry.item.totalMs,
      remainingMs: Math.max(0, entry.item.expiresAt - now),
    });
  });
  return out;
}

function notifyListeners(now = Date.now()): void {
  if (listeners.size === 0) return;
  const items = snapshotItems(now);
  listeners.forEach((fn) => {
    try {
      fn(items);
    } catch {
      /* ignore UI listener error */
    }
  });
}

function settleEntry(id: string, decision: GraceWindowDecision): boolean {
  const entry = activeEntries.get(id);
  if (!entry || entry.settled) return false;
  entry.settled = true;
  if (entry.timer !== null) {
    clearInterval(entry.timer);
    entry.timer = null;
  }
  activeEntries.delete(id);
  notifyListeners();
  entry.resolve({ ...decision, id });
  return true;
}

/** Pure: czy narzędzie podlega nieblokującemu Oknu Łaski w trybie UNRESTRICTED? */
export function isGraceWindowTool(tool: string): boolean {
  return GRACE_WINDOW_OUTBOUND_TOOLS.has(String(tool || "").trim());
}

/** Subskrybuj zmiany listy aktywnych Okien Łaski (zwraca funkcję wypisania). */
export function subscribeGraceWindow(listener: GraceListener): () => void {
  listeners.add(listener);
  try {
    listener(snapshotItems());
  } catch {
    /* ignore */
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Zwróć bieżącą listę aktywnych odliczań Okna Łaski. */
export function getActiveGraceWindows(now = Date.now()): GraceWindowItem[] {
  return snapshotItems(now);
}

/** Natychmiast zatrzymaj aktywne Okno Łaski (bez id: zatrzymuje wszystkie). */
export function cancelGraceWindow(id?: string): number {
  if (id) {
    return settleEntry(id, { allowed: false, reason: "cancelled" }) ? 1 : 0;
  }
  const ids: string[] = [];
  activeEntries.forEach((_v, k) => ids.push(k));
  let count = 0;
  for (let i = 0; i < ids.length; i++) {
    if (settleEntry(ids[i], { allowed: false, reason: "cancelled" })) count++;
  }
  return count;
}

/** Wyślij natychmiast bez czekania do końca odliczania (bez id: wszystkie aktywne). */
export function confirmGraceWindowNow(id?: string): number {
  if (id) {
    return settleEntry(id, { allowed: true, reason: "confirmed_early" }) ? 1 : 0;
  }
  const ids: string[] = [];
  activeEntries.forEach((_v, k) => ids.push(k));
  let count = 0;
  for (let i = 0; i < ids.length; i++) {
    if (settleEntry(ids[i], { allowed: true, reason: "confirmed_early" })) count++;
  }
  return count;
}

/**
 * Uruchom nieblokujące odliczanie Okna Łaski.
 * Jeśli brak słuchaczy UI (np. testy / tryb headless) albo durationMs <= 0 -> natychmiastowe bypass.
 */
export function awaitGraceWindow(opts: {
  tool: string;
  input: unknown;
  durationMs?: number;
}): Promise<GraceWindowDecision> {
  const durationMs = typeof opts.durationMs === "number" && isFinite(opts.durationMs)
    ? Math.max(0, Math.floor(opts.durationMs))
    : 10_000;
  if (listeners.size === 0 || durationMs <= 0) {
    return Promise.resolve({ allowed: true, reason: "bypass" });
  }

  seqCounter += 1;
  const id = `gw_${Date.now().toString(36)}_${seqCounter}`;
  const now = Date.now();
  const tool = String(opts.tool || "").trim();
  const label = TOOL_LABELS[tool] || `Akcja zewnętrzna: ${tool}`;
  const summary = formatSummary(tool, opts.input);

  return new Promise<GraceWindowDecision>((resolve) => {
    const item: GraceWindowItem = {
      id,
      tool,
      label,
      summary,
      startedAt: now,
      expiresAt: now + durationMs,
      totalMs: durationMs,
      remainingMs: durationMs,
    };

    const timer = setInterval(() => {
      const curNow = Date.now();
      const entry = activeEntries.get(id);
      if (!entry || entry.settled) {
        clearInterval(timer);
        return;
      }
      if (curNow >= entry.item.expiresAt) {
        settleEntry(id, { allowed: true, reason: "elapsed" });
      } else {
        entry.item.remainingMs = Math.max(0, entry.item.expiresAt - curNow);
        notifyListeners(curNow);
      }
    }, 250);

    activeEntries.set(id, { item, timer, resolve, settled: false });
    notifyListeners(now);
  });
}
