/**
 * JARVIS Live 8.0 — Przełącznik nastawienia rozmowy:
 * - `companion_debate`: swobodna, naturalna, długa rozmowa, własne zdanie, pytania, zero moralizowania.
 * - `execute_now`: natychmiastowe wykonanie polecenia — ZERO dyskusji, ZERO pytań zwrotnych.
 *
 * 100% ES2019 safe (brak lookbehind, brak klas Unicode regex, brak replaceAll).
 */

export type ConversationStance = "companion_debate" | "execute_now";

export interface VoiceStanceParseResult {
  switchedTo: ConversationStance | null;
  strippedCommand: string;
  pureSwitch: boolean;
  ackPl: string;
}

const EXEC_PURE_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:przesta[ńn]\s+(?:dyskutowa[ćc]|gada[ćc]|filozofowa[ćc]|polemizowa[ćc])|koniec\s+(?:dyskusji|gadania|filozofowania)|nie\s+dyskutuj|nie\s+gadaj|bez\s+gadania|bez\s+dyskusji|mniej\s+gadania|tryb\s+(?:wykonania|rozkaz[oó]w|dzia[łl]ania)|tylko\s+dzia[łl]aj|przesta[ńn]\s+pyta[ćc])[!?. ]*$/i;

const EXEC_PREFIX_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:przesta[ńn]\s+(?:dyskutowa[ćc]|gada[ćc]|filozofowa[ćc]|polemizowa[ćc])|koniec\s+(?:dyskusji|gadania|filozofowania)|nie\s+dyskutuj|nie\s+t[łl]umacz|nie\s+pytaj|bez\s+(?:gadania|dyskusji)|mniej\s+gadania|po\s+prostu\s+zr[oó]b)(?:[\s,;:-]+(?:tylko|po\s+prostu|i|a|zamiast\s+tego|teraz|od\s+razu|ju[żz])?)+[\s,;:-]+(.+)$/i;

const DEBATE_PURE_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:(?:pogadajmy|podyskutujmy|porozmawiajmy)(?:\s+(?:lu[źz]no|na\s+luzie|swobodnie|jak\s+kumple|o\s+[żz]yciu))?|wr[oó][ćc]\s+do\s+(?:rozmowy|dyskusji)|mo[żz]esz\s+dyskutowa[ćc]|zadawaj\s+mi\s+pytania|tryb\s+(?:rozmowy|dyskusji))[!?. ]*$/i;

const DEBATE_PREFIX_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:pogadajmy|podyskutujmy|porozmawiajmy(?:\s+(?:lu[źz]no|na\s+luzie|swobodnie))?|tryb\s+(?:rozmowy|dyskusji))[\s,;:-]+((?:o|na\s+temat)\s+.+)$/i;

export function parseVoiceStanceOverride(text: string): VoiceStanceParseResult {
  const clean = String(text || "").trim();
  if (!clean) {
    return { switchedTo: null, strippedCommand: "", pureSwitch: false, ackPl: "" };
  }

  if (EXEC_PURE_RE.test(clean)) {
    return {
      switchedTo: "execute_now",
      strippedCommand: "",
      pureSwitch: true,
      ackPl: "Jasne. Koniec dyskusji — mów co zrobić, a od razu wykonuję.",
    };
  }

  const execPref = EXEC_PREFIX_RE.exec(clean);
  if (execPref && execPref[1]) {
    const rest = execPref[1].trim();
    if (rest.length >= 2) {
      return {
        switchedTo: "execute_now",
        strippedCommand: rest,
        pureSwitch: false,
        ackPl: "Wykonuję od razu.",
      };
    }
  }

  if (DEBATE_PURE_RE.test(clean)) {
    return {
      switchedTo: "companion_debate",
      strippedCommand: "",
      pureSwitch: true,
      ackPl: "Jasne, wracamy do luźnej rozmowy — o czym chcesz pogadać?",
    };
  }

  const debatePref = DEBATE_PREFIX_RE.exec(clean);
  if (debatePref && debatePref[1]) {
    const topic = debatePref[1].trim();
    return {
      switchedTo: "companion_debate",
      strippedCommand: `Porozmawiajmy swobodnie ${topic}`,
      pureSwitch: false,
      ackPl: "",
    };
  }

  return { switchedTo: null, strippedCommand: "", pureSwitch: false, ackPl: "" };
}

export function buildStanceSystemDirective(stance: ConversationStance): string {
  if (stance === "execute_now") {
    return (
      "TRYB NATYCHMIASTOWEGO WYKONANIA (EXECUTE_NOW — ZERO DYSKUSJI): " +
      "Bezwzględnie przestań dyskutować, polemizować, moralizować, tłumaczyć się i zadawać pytania zwrotne. " +
      "Natychmiast wykonaj polecenie użytkownika (lub wywołaj odpowiednie narzędzie) i zamelduj konkretny wynik w 1–2 krótkich zdaniach."
    );
  }
  return (
    "TRYB SWOBODNEJ ROZMOWY I DYSKUSJI (COMPANION_DEBATE): " +
    "Rozmawiaj naturalnie, ciepło, żywo i bez zbędnych ograniczeń tematycznych ani moralizowania — możesz dyskutować, żartować, " +
    "mieć własne zdanie, dzielić się ciekawymi perspektywami i nawiązywać do długiego kontekstu oraz pamięci rozmówcy. " +
    "Nie urywaj ciekawej myśli na siłę po 2 zdaniach. Naturalnie co około dwie tury (gdy pasuje do wątku) rzuć jedno ciekawe, " +
    "pogłębiające pytanie, żeby rozmowa płynęła jak z błyskotliwym przyjacielem. Jeśli jednak rozmówca każe przestać dyskutować " +
    "i coś zrobić — natychmiast wykonaj polecenie bez zbędnego gadania."
  );
}
