// Prawdomówność poleceń głosowych/tekstowych: model nie może twierdzić, że coś wykonał,
// jeśli w tej turze nie było wywołania narzędzia z POTWIERDZONYM wynikiem.
// Czyste i testowalne (S9/ES2019-safe). Nie loguje treści — tylko nazwę narzędzia i status.

export type TruthStatus = "SUCCESS" | "UNVERIFIED" | "UNAVAILABLE" | "FAILED" | "PERMISSION_REQUIRED";

/** Kontrakt wyniku każdego narzędzia sterującego: success, status, result, error, evidence. */
export interface ToolEnvelope {
  success: boolean;
  status: TruthStatus;
  result: unknown;
  error: string | null;
  evidence: Record<string, unknown>;
}

export function makeEnvelope(
  status: TruthStatus,
  opts: { result?: unknown; error?: string | null; evidence?: Record<string, unknown> } = {},
): ToolEnvelope {
  return { success: status === "SUCCESS", status, result: opts.result ?? null, error: opts.error ?? null, evidence: opts.evidence ?? {} };
}

/** Tekst narzędzia: czytelny prefiks `[STATUS][kanał] opis` + jedna linia JSON z kontraktem. */
export function formatEnvelope(channel: string, summary: string, env: ToolEnvelope): string {
  return `[${env.status}][${channel}] ${summary}\n${JSON.stringify(env)}`;
}

export function statusOfToolOutput(text: string): TruthStatus | "UNKNOWN" {
  const m = /^\s*\[(SUCCESS|UNVERIFIED|UNAVAILABLE|FAILED|PERMISSION_REQUIRED)\]/.exec(String(text || ""));
  if (m) return m[1] as TruthStatus;
  const j = /\{"success":(true|false),"status":"(SUCCESS|UNVERIFIED|UNAVAILABLE|FAILED|PERMISSION_REQUIRED)"/.exec(String(text || ""));
  return j ? (j[2] as TruthStatus) : "UNKNOWN";
}

interface TurnToolNote {
  tool: string;
  status: TruthStatus | "UNKNOWN";
}

let turnLog: TurnToolNote[] = [];

export function beginTurnToolLog(): void {
  turnLog = [];
}

/** Zapisuje tylko nazwę i status (bez treści wyniku — brak tokenów/treści sesji w logu). */
export function noteToolResult(tool: string, output: string): void {
  turnLog.push({ tool, status: statusOfToolOutput(output) });
}

export function getTurnToolLog(): TurnToolNote[] {
  return turnLog.slice();
}

/** Prefiksy narzędzi, których sukces można przywołać jako dowód wykonania czynności. */
const ACTION_TOOL_RE = /^(desktop_|browser_|system_browser_open|operator_|dual_cortex|computer_)/;

// Twierdzenia o wykonaniu czynności na komputerze/przeglądarce (1. os. i strona bierna, S9/ES2019-safe).
const CLAIM_RE = new RegExp(
  [
    "\\b(zminimalizowa|zmaksymalizowa|przywr[oó]ci|przełączy|przelaczy|otworzy|uruchomi|przesuną|przesuna|wpisa|wysła|wysla|zamkną|zamkna|klikną|klikna|przenios|ułoży|ulozy|ustawi|rozmieści|rozmiesci)(ł|l)?(em|am)\\b",
    "\\bokno (zostało|zostalo|jest już|jest juz|jest teraz) (zminimalizowane|zmaksymalizowane|przywrócone|przywrocone|zamknięte|zamkniete|aktywne)",
    "\\bI (have )?(minimi[sz]ed|maximi[sz]ed|restored|switched|opened|closed|launched|clicked|sent)\\b",
    "\\bgemini (nadal |wciąż |wciaz |właśnie |wlasnie |już |juz )?(skończył|skonczyl|zakończył|zakonczyl|generuje|pracuje|odpowiada)\\b",
  ].join("|"),
  "i",
);

export function claimsExecution(text: string): boolean {
  return CLAIM_RE.test(String(text || ""));
}

export interface GuardResult {
  text: string;
  rewritten: boolean;
  reason?: "no-tool-call" | "tool-not-confirmed";
}

/**
 * Jeśli odpowiedź twierdzi, że czynność wykonano, a w turze nie było ŻADNEGO narzędzia akcji
 * z statusem SUCCESS — zamień ją na uczciwy komunikat. Status bez dowodu (UNVERIFIED/UNKNOWN) = brak potwierdzenia.
 */
export function guardUnverifiedClaims(reply: string, log: TurnToolNote[] = getTurnToolLog()): GuardResult {
  const text = String(reply || "");
  if (!claimsExecution(text)) return { text, rewritten: false };
  const actions = log.filter((n) => ACTION_TOOL_RE.test(n.tool));
  if (actions.some((n) => n.status === "SUCCESS")) return { text, rewritten: false };
  if (actions.length === 0) {
    return {
      text: "Nie udało się potwierdzić wykonania: w tej turze nie uruchomiłem żadnego narzędzia sterującego, więc nie twierdzę, że to zrobiłem. Powiedz polecenie jeszcze raz, a wykonam je i sprawdzę wynik.",
      rewritten: true,
      reason: "no-tool-call",
    };
  }
  const last = actions[actions.length - 1];
  const why =
    last.status === "PERMISSION_REQUIRED"
      ? "brakuje uprawnienia lub autoryzacji"
      : last.status === "UNAVAILABLE"
        ? "sterowanie jest niedostępne w tej sesji"
        : last.status === "FAILED"
          ? "narzędzie zgłosiło błąd"
          : "nie ma dowodu, że stan się zmienił";
  return {
    text: `Nie udało się potwierdzić wykonania (${last.tool}: ${last.status}) — ${why}. Nie będę udawał, że się udało.`,
    rewritten: true,
    reason: "tool-not-confirmed",
  };
}

/** Reguła do promptów systemowych (Live + tekst). */
export const TRUTHFULNESS_RULE =
  "PRAWDOMÓWNOŚĆ: nigdy nie mów, że wykonałeś czynność (minimalizacja okna, przełączenie karty, otwarcie strony, kliknięcie), dopóki narzędzie nie zwróciło statusu SUCCESS z dowodem. UNVERIFIED/FAILED/UNAVAILABLE/PERMISSION_REQUIRED → powiedz dokładnie, czego brakuje. Nieznany stan → „Nie udało się potwierdzić”. Odczyt okien/kart NIE jest zgodą na wysyłanie wiadomości, zakupy ani inne działania zewnętrzne.";
