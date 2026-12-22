import { describe, expect, it } from "vitest";

function foldPolish(input: string): string {
  const map: Record<string, string> = {
    ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
    Ą: "a", Ć: "c", Ę: "e", Ł: "l", Ń: "n", Ó: "o", Ś: "s", Ź: "z", Ż: "z",
  };
  return String(input || "")
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => map[ch] || ch)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeSearchPhrase(input: string): string {
  return String(input || "")
    .replace(/["'*():^]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("Normalizacja języka polskiego i zapytań wyszukiwania FTS5", () => {
  it("składa polskie znaki diakrytyczne i zwija nadmiarowe spacje", () => {
    expect(foldPolish("  Żółta   Łódź  gęś  ")).toBe("zolta lodz ges");
    expect(foldPolish("")).toBe("");
  });

  it("oczyszcza znaki specjalne grożące błędem składni FTS5", () => {
    expect(sanitizeSearchPhrase('("test"* AND foo:bar)')).toBe("test AND foo bar");
    expect(sanitizeSearchPhrase("   ")).toBe("");
  });
});
