export type LocalToolCommand =
  | { name: "add_task"; input: { title: string } }
  | { name: "add_note"; input: { text: string } }
  | { name: "send_sms"; input: { number: string; body: string } }
  | { name: "make_call"; input: { number: string } };

// Zwarty numer 7..15 cyfr LUB standardowe grupowanie bloków (chroni przed zjadaniem początkowych cyfr treści SMS).
const DIRECT_PHONE_PATTERN =
  "(?:\\+?\\d{7,15}|\\+\\d{1,3}[\\s-]\\d{7,12}|(?:\\+\\d{1,3}[\\s-])?(?:\\d{3}(?:[\\s-]\\d{3}){2}|\\d{2}[\\s-]\\d{3}[\\s-]\\d{2}[\\s-]\\d{2}|\\d{3}[\\s-]\\d{2}[\\s-]\\d{2}))";

const FOLLOWUP_CLAUSE_RE =
  /(?:[.!?;]\s+|\s+(?:a\s+potem|i\s+potem|nast[eę]pnie|oraz\s+(?:sprawd[zź]|przeanalizuj|wyja[sś]nij|por[oó]wnaj|podsumuj|napisz|wy[sś]lij|zadzwo[ńn]))\b)/i;

const SMS_CMD_RE = new RegExp(
  "^\\s*(?:Jarvis[, ]+)?(wy[sś]lij|napisz)\\s+(?:mi\\s+)?sms(?:a)?\\s+(?:na|do|pod)\\s+(?:numer\\s+)?(" +
    DIRECT_PHONE_PATTERN +
    ")(?:\\s*(?:(o\\s+tre[sś]ci|z\\s+tre[sś]ci[ąa]|tre[sś][ćc])\\s*[:,-]?|([:,])|\\s+(-)\\s+)\\s*|\\s+)(.+?)\\s*$",
  "i",
);

const CALL_CMD_RE = new RegExp(
  "^\\s*(?:Jarvis[, ]+)?(?:(?:zadzwo[ńn]|po[łl][ąa]cz(?:\\s+si[ęe])?)\\s+(?:na|pod|do)\\s+(?:numer\\s+)?|wybierz\\s+(?:(?:na|pod|do)\\s+)?numer\\s+)(" +
    DIRECT_PHONE_PATTERN +
    ")\\s*[.!?]?\\s*$",
  "i",
);

function normalizeDirectPhone(raw: string): string {
  if (/^\s*\d{4}-\d{2}-\d{2}\s*$/.test(raw)) return "";
  const cleaned = raw.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  const digits = cleaned.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? cleaned : "";
}

/** Explicit local commands (0 ms without waiting for LLM; still routed through runTool consent + audit). */
export function parseLocalToolCommand(text: string): LocalToolCommand | null {
  if (!text || /[\r\n]/.test(text)) return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 320) return null;

  const match = /^\s*(?:Jarvis[, ]+)?dodaj\s+(zadanie|notatk[ęe])\s*:\s*(.+?)\s*$/i.exec(trimmed);
  if (match) {
    const kind = match[1].toLowerCase();
    const payload = match[2].trim();
    const maxLen = kind === "zadanie" ? 180 : 280;
    if (payload && payload.length <= maxLen && !/\?\s*$/.test(payload) && !FOLLOWUP_CLAUSE_RE.test(payload)) {
      return kind === "zadanie"
        ? { name: "add_task", input: { title: payload } }
        : { name: "add_note", input: { text: payload } };
    }
    return null;
  }

  // Bezpośredni SMS na numer: „wyślij sms na 600100200 testuje”, „wyślij sms do +48 600 100 200 o treści: hej”
  const smsMatch = SMS_CMD_RE.exec(trimmed);
  if (smsMatch) {
    const verb = smsMatch[1].toLowerCase();
    const number = normalizeDirectPhone(smsMatch[2]);
    const hasExplicitMarker = Boolean(smsMatch[3] || smsMatch[4] || smsMatch[5]);
    const rawBody = smsMatch[6].trim();
    const isQuoted = /^["„«'].+["”»']$/.test(rawBody);
    const body = rawBody.replace(/^["„”'«»]+|["„”'«»]+$/g, "").trim();
    if (!number || !body || body.length > 240) return null;
    // „napisz sms…” bez jawnego znacznika treści („o treści”, „:”, cudzysłów) to prośba o zredagowanie przez LLM.
    if (verb.indexOf("napisz") === 0 && !hasExplicitMarker && !isQuoted) return null;
    if (!hasExplicitMarker && !isQuoted && FOLLOWUP_CLAUSE_RE.test(body)) return null;
    return { name: "send_sms", input: { number, body } };
  }

  // Bezpośrednie połączenie na numer: „zadzwoń na 600100200”, „zadzwoń pod +48 600 100 200”
  const callMatch = CALL_CMD_RE.exec(trimmed);
  if (callMatch) {
    const number = normalizeDirectPhone(callMatch[1]);
    if (number) return { name: "make_call", input: { number } };
  }

  return null;
}
