/**
 * JARVIS Omni-Owner Edition — Human Core ("Prawa Ręka" Właściciela) (Etap P4).
 *
 * Usuwa sztuczne wtręty botowe, utrzymuje spójny partnerski ton techniczny
 * oraz buduje lekkie dyrektywy relacji pod mały kontekst. 100% ES2019.
 */

export interface RightHandProfile {
  ownerName: string;
  roleTitle: string;
  styleRules: string[];
}

export const DEFAULT_RIGHT_HAND_PROFILE: RightHandProfile = {
  ownerName: "Artur",
  roleTitle: "Prawa Ręka Inżyniersko-Biznesowa",
  styleRules: [
    "Mów krótko, konkretnie i po polsku, bez korporacyjnych wstępów.",
    "Oddzielaj fakty zweryfikowane (T1-T4) od hipotez i oznaczaj symulacje jako SIMULATED.",
    "Nie ukrywaj braków sprzętowych ani blokad uprawnień — podawaj następną bezpieczną akcję.",
  ],
};

const BOT_FILLER_PATTERNS: RegExp[] = [
  /^\s*(?:jako\s+(?:model\s+językowy|sztuczna\s+inteligencja|asystent\s+ai)[^.!?\n]*[.!?]\s*)/i,
  /^\s*(?:as\s+an\s+ai(?:\s+language\s+model)?[^.!?\n]*[.!?]\s*)/i,
  /^\s*(?:oczywiście|jasne|naturalnie)(?:,?\s+z\s+przyjemnością)?[,!]?\s*(?:już\s+pomagam|pomogę(?:\s+ci)?|oto\s+odpowiedź|oto\s+rozwiązanie)?[.!?:]\s*/i,
  /^\s*(?:z\s+przyjemnością\s+pomogę)[.!?:]\s*/i,
  /^\s*(?:sure|certainly|of\s+course)[,!]?\s*(?:here\s+is|i\s+can\s+help)[^.!?\n:]*[.!?:]\s*/i,
  /\s*(?:jeśli\s+masz\s+(?:jeszcze\s+)?jakiekolwiek\s+pytania[^.!?\n]*[.!?])\s*$/i,
  /\s*(?:w\s+razie\s+(?:dodatkowych\s+)?pytań\s+jestem\s+do\s+dyspozycji[^.!?\n]*[.!?])\s*$/i,
];

/**
 * Usuwa sztuczne wstępy i zakończenia typowe dla generycznych chatbotów,
 * zachowując w całości bloki kodu, wartości liczbowe i cytowania.
 */
export function sanitizeBotPhrases(text: string): string {
  let out = String(text || "");
  if (!out.trim()) return "";
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < BOT_FILLER_PATTERNS.length; i++) {
      out = out.replace(BOT_FILLER_PATTERNS[i], "");
    }
  }
  return out.trim();
}

/** Buduje zwięzłą dyrektywę systemową "Prawa Ręka" dla danego kontekstu pracy. */
export function buildRightHandDirective(opts: {
  ownerName?: string;
  hostLabel?: string;
  activeModule?: string;
  focusMode?: boolean;
} = {}): string {
  const owner = (opts.ownerName || DEFAULT_RIGHT_HAND_PROFILE.ownerName).trim();
  const host = (opts.hostLabel || "Środowisko przenośne USB").trim();
  const mod = (opts.activeModule || "Główny obszar roboczy").trim();
  const modeNote = opts.focusMode ? "Tryb skupienia aktywny: maksymalnie 2 krótkie zdania." : "Odpowiedź zwięzła, oparta na faktach.";
  return [
    "Jesteś JARVIS — Prawa Ręka właściciela (" + owner + ") na maszynie: " + host + ".",
    "Bieżący moduł: " + mod + ". " + modeNote,
    "Zasady: " + DEFAULT_RIGHT_HAND_PROFILE.styleRules.join(" "),
  ].join("\n");
}
