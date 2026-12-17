import { captureContextSnapshot, type ContextSnapshot } from "./contextSnapshotBuffer";

export type LocalToolCommand =
  | { name: "add_task"; input: { title: string } }
  | { name: "add_note"; input: { text: string } }
  | { name: "send_sms"; input: { number: string; body: string } }
  | { name: "make_call"; input: { number: string } }
  | { name: "forge_capture_fix"; input: { description: string; snapshot: ContextSnapshot } }
  | { name: "aether_point_at"; input: { query: string } }
  | { name: "aether_reality_bridge"; input: { variant?: "valid" | "faulty" } };

function normalizeDirectPhone(raw: string): string {
  const cleaned = raw.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  const digits = cleaned.replace(/\D/g, "");
  return digits.length >= 3 && digits.length <= 15 ? cleaned : "";
}

/** Explicit local commands (0 ms without waiting for LLM; still routed through runTool consent + audit). */
export function parseLocalToolCommand(text: string): LocalToolCommand | null {
  if (/^\s*(?:jarvis[, ]+)?zr[oó]bmy\s+to[.!?]*\s*$/i.test(text)) {
    return { name: "aether_reality_bridge", input: { variant: "valid" } };
  }
  const pointMatch = /^\s*(?:jarvis[, ]+)?(?:poka[żz]\s+palcem|wska[żz]\s+palcem)\s+([^]+?)\s*$/i.exec(text);
  if (pointMatch && pointMatch[1].trim() && pointMatch[1].length <= 240) {
    return { name: "aether_point_at", input: { query: pointMatch[1].trim() } };
  }
  const fixMatch =
    /^\s*(?:\/fix\b[:\s-]*|(?:jarvis[, ]+)?(?:zapisz(?:\s+w|\s+do)?\s+do\s+poprawy|zapisz\s+do\s+poprawy|do\s+poprawy)\s*[:\s-]+)([^]+?)\s*$/i.exec(
      text,
    );
  if (fixMatch && fixMatch[1].trim() && fixMatch[1].length <= 4000) {
    return {
      name: "forge_capture_fix",
      input: {
        description: fixMatch[1].trim(),
        snapshot: captureContextSnapshot(),
      },
    };
  }

  const match = /^\s*(?:Jarvis[, ]+)?dodaj\s+(zadanie|notatk[ęe])\s*:\s*([^]+?)\s*$/i.exec(text);
  if (match && match[2].trim() && match[2].length <= 4000) {
    return match[1].toLowerCase() === "zadanie"
      ? { name: "add_task", input: { title: match[2].trim() } }
      : { name: "add_note", input: { text: match[2].trim() } };
  }

  // Bezpośredni SMS na numer: „wyślij sms na 600100200 testuje”, „wyślij sms do +48 600 100 200 o treści: hej”
  const smsMatch = /^\s*(?:Jarvis[, ]+)?(?:wy[sś]lij|napisz)\s+(?:mi\s+)?sms(?:a)?\s+(?:na|do|pod)\s+(?:numer\s+)?(\+?[\d][\d\s-]{5,18}[\d])\s*(?:(?:o\s+tre[sś]ci|z\s+tre[sś]ci[ąa]|tre[sś][ćc])\s*[:,-]?|[:, -]+)\s*([^]+?)\s*$/i.exec(text);
  if (smsMatch) {
    const number = normalizeDirectPhone(smsMatch[1]);
    const body = smsMatch[2].replace(/^["„”'«»]+|["„”'«»]+$/g, "").trim();
    if (number && body && body.length <= 1600) {
      return { name: "send_sms", input: { number, body } };
    }
  }

  // Bezpośrednie połączenie na numer: „zadzwoń na 600100200”, „zadzwoń pod +48 600 100 200”
  const callMatch = /^\s*(?:Jarvis[, ]+)?(?:zadzwo[ńn]|po[łl][ąa]cz(?:\s+si[ęe])?|wybierz)\s+(?:na|pod|do)\s+(?:numer\s+)?(\+?[\d][\d\s-]{5,18}[\d])\s*[.!?]?\s*$/i.exec(text);
  if (callMatch) {
    const number = normalizeDirectPhone(callMatch[1]);
    if (number) return { name: "make_call", input: { number } };
  }

  return null;
}
