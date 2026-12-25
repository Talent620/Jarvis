/**
 * JARVIS Forge — Formatowanie celów misji do czystego, ludzkiego tytułu po polsku.
 * Ukrywa wieloakapitowe instrukcje techniczne (`[AUTONOMICZNE ULEPSZENIE ...]`, `edit_file ...`)
 * za rozwijanym panelem `<details>`, zachowując pełny prompt dla diagnostyki.
 * 100% ES2019 safe (Chrome 79 / S9 compatible).
 */
export interface ForgeMissionDisplay {
  titlePl: string;
  categoryPl: string | null;
  technicalPrompt: string;
  hasTechnicalPrompt: boolean;
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trim()}…`;
}

export function formatForgeMissionDisplay(rawGoal?: string | null): ForgeMissionDisplay {
  const raw = String(rawGoal || "").replace(/\r\n/g, "\n").trim();
  if (!raw) {
    return {
      titlePl: "Misja bez tytułu",
      categoryPl: null,
      technicalPrompt: "",
      hasTechnicalPrompt: false,
    };
  }

  let categoryPl: string | null = null;
  const catMatch = raw.match(/Kategoria:\s*([^\n\]|]+)/i);
  if (catMatch && catMatch[1]) {
    categoryPl = catMatch[1].trim().slice(0, 60);
  }

  const looksTechnical =
    raw.indexOf("\n") >= 0 ||
    raw.length > 140 ||
    /^\[AUTONOMICZNE\s+ULEPSZENIE/i.test(raw) ||
    /WYMAGANIE\s+WYKONANIA:|edit_file|ZADANIE:/i.test(raw);

  if (!looksTechnical) {
    return {
      titlePl: raw,
      categoryPl,
      technicalPrompt: raw,
      hasTechnicalPrompt: false,
    };
  }

  // 1) Szukaj jawnej linii `ZADANIE: ...` lub `CEL: ...`
  const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const taskMatch = lines[i].match(/^(?:ZADANIE|CEL|TYTU[ŁL])\s*:\s*(.+)$/i);
    if (taskMatch && taskMatch[1].trim().length >= 4) {
      return {
        titlePl: truncateText(taskMatch[1].trim(), 110),
        categoryPl,
        technicalPrompt: raw,
        hasTechnicalPrompt: true,
      };
    }
  }

  // 2) Pomijaj nagłówki w nawiasach kwadratowych `[AUTONOMICZNE ULEPSZENIE ...]`
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].replace(/^\[[^\]]+\]\s*/, "").trim();
    if (ln.length >= 6 && !/^(?:WYMAGANIE\s+WYKONANIA|ZASADY|PLIKI|TEST)/i.test(ln)) {
      return {
        titlePl: truncateText(ln, 110),
        categoryPl,
        technicalPrompt: raw,
        hasTechnicalPrompt: true,
      };
    }
  }

  return {
    titlePl: truncateText(raw.replace(/^\[[^\]]+\]\s*/, "") || raw, 110),
    categoryPl,
    technicalPrompt: raw,
    hasTechnicalPrompt: true,
  };
}
