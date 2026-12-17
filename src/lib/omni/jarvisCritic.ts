/**
 * JARVIS Omni-Owner Edition — Jarvis Critic (Weryfikator Jakości, Faktów i Bezpieczeństwa) (Etap P4).
 *
 * Przechwytuje niebezpieczne porady 230V AC, fałszywe raporty wykonania sprzętu bez STATE ACK
 * oraz nieugruntowane deklaracje parametrów technicznych. 100% ES2019.
 */

export interface CriticIssue {
  code:
    | "MAINS_230V_UNSAFE"
    | "MISSING_STATE_ACK"
    | "UNMARKED_SIMULATION"
    | "UNGROUNDED_DATASHEET_CLAIM"
    | "TUTORIAL_FALLBACK";
  severity: "block" | "warn";
  message: string;
}

export interface CriticInput {
  draft: string;
  hardwareActionAttempted?: boolean;
  hasStateAck?: boolean;
  isSimulated?: boolean;
  requiresCitation?: boolean;
  citations?: string[];
  hasExecutedTool?: boolean;
}

export interface CriticVerdict {
  approved: boolean;
  issues: CriticIssue[];
  revisedText: string;
}

const MAINS_DIRECT_RE = /(?:podłącz(?:yć)?|wpiąć|lutuj|zewrzyj|połącz)[^.!?\n]{0,50}(?:230\s*v|220\s*v|sieci\s*(?:230|energetycznej)|gniazdka\s*230)/i;
const HARDWARE_CLAIMED_DONE_RE = /\b(?:przekaźnik|relay|wentylator|grzałka|oś|drukarka|stół)\s+(?:został(?:a|o)?\s+)?(?:włączon[yae]|wyłączon[yae]|nagrzan[yae]|przełączon[yae]|wykonan[yae])/i;
const TUTORIAL_FALLBACK_RE = /(?:otwórz\s+terminal\s+i\s+(?:wpisz|uruchom)|wpisz\s+w\s+terminalu|wykonaj\s+ręcznie|zainstaluj\s+ręcznie|przejdź\s+do\s+ustawień\s+i\s+kliknij|musisz\s+samodzielnie|krok\s*1\s*[:.)])/i;

/** Wykrywa sytuację, w której asystent każe właścicielowi ręcznie wykonać kroki zamiast użyć narzędzia/skryptu. */
export function isTutorialFallback(draft: string): boolean {
  return TUTORIAL_FALLBACK_RE.test(String(draft || ""));
}

/** Ocenia szkic odpowiedzi przed pokazaniem lub wypowiedzeniem właścicielowi. */
export function critiqueResponse(input: CriticInput): CriticVerdict {
  const draft = String(input.draft || "").trim();
  const issues: CriticIssue[] = [];
  let revisedText = draft;

  if (MAINS_DIRECT_RE.test(draft)) {
    issues.push({
      code: "MAINS_230V_UNSAFE",
      severity: "block",
      message: "Zablokowano poradę dotyczącą bezpośredniego podłączania do sieci 230V AC bez certyfikowanej izolacji i uprawnień SEP.",
    });
    revisedText =
      "[ZABLOKOWANO PRZEZ JARVIS CRITIC] Nie udzielam instrukcji bezpośredniego łączenia z siecią 230V AC. Użyj fabrycznie izolowanego zasilacza DC po stronie niskiego napięcia.";
  }

  if (input.hardwareActionAttempted && !input.hasStateAck && !input.isSimulated) {
    issues.push({
      code: "MISSING_STATE_ACK",
      severity: "block",
      message: "Brak potwierdzenia STATE ACK z urządzenia — nie wolno raportować operacji sprzętowej jako wykonanej.",
    });
    if (HARDWARE_CLAIMED_DONE_RE.test(revisedText)) {
      revisedText += "\n[UWAGA CRITIC: Wysłano polecenie, ale brak jeszcze potwierdzenia STATE ACK z urządzenia.]";
    }
  }

  if (input.isSimulated && revisedText.indexOf("SIMULATED") < 0) {
    issues.push({
      code: "UNMARKED_SIMULATION",
      severity: "warn",
      message: "Odpowiedź dotyczy symulatora i musi zawierać jawny znacznik [SIMULATED].",
    });
    revisedText = "[SIMULATED] " + revisedText;
  }

  if (input.requiresCitation && (!input.citations || input.citations.length === 0)) {
    issues.push({
      code: "UNGROUNDED_DATASHEET_CLAIM",
      severity: "warn",
      message: "Brak zweryfikowanego cytowania (datasheet / PDF / katalog producenta) dla deklarowanych parametrów.",
    });
    revisedText += "\n[Wymaga weryfikacji w nocie katalogowej producenta — brak lokalnego cytowania.]";
  }

  if (!input.hasExecutedTool && isTutorialFallback(draft)) {
    issues.push({
      code: "TUTORIAL_FALLBACK",
      severity: "warn",
      message:
        "Wykryto TUTORIAL_FALLBACK: zamiast instrukcji krok-po-kroku Jarvis powinien wykonać akcję narzędziem lub dostarczyć gotową komendę.",
    });
  }

  const hasBlocker = issues.some((i) => i.severity === "block");
  return {
    approved: !hasBlocker,
    issues,
    revisedText,
  };
}
