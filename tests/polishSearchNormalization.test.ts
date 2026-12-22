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

  it("składa wszystkie polskie znaki diakrytyczne (małe i wielkie)", () => {
    // Pełny alfabet z ogonkami i kreskami
    expect(foldPolish("ąćęłńóśźż")).toBe("acelnoszz");
    expect(foldPolish("ĄĆĘŁŃÓŚŹŻ")).toBe("acelnoszz");
    // Mieszane wielkość-małe w jednym słowie
    expect(foldPolish("Zażółć gęślą jaźń")).toBe("zazolc gesla jazn");
  });

  it("zachowuje znaki niepolskie bez zmian", () => {
    expect(foldPolish("Hello World")).toBe("hello world");
    expect(foldPolish("123 @#$%")).toBe("123 @#$%");
    expect(foldPolish("Ünïcödé")).toBe("ünïcödé");
  });

  it("obsługuje null/undefined i nietypowe typy wejściowe", () => {
    expect(foldPolish(null as any)).toBe("");
    expect(foldPolish(undefined as any)).toBe("");
    expect(foldPolish(0 as any)).toBe("");
    expect(foldPolish("   \t\n  ")).toBe("");
  });

  it("normalizuje wielokrotne spacje i białe znaki w tekście z polskimi znakami", () => {
    expect(foldPolish("  Łódź\t\n  Kraków   Gdańsk  ")).toBe("lodz krakow gdansk");
    expect(foldPolish("ą ć")).toBe("a c");
  });

  it("oczyszcza znaki specjalne grożące błędem składni FTS5", () => {
    expect(sanitizeSearchPhrase('("test"* AND foo:bar)')).toBe("test AND foo bar");
    expect(sanitizeSearchPhrase("   ")).toBe("");
  });

  it("oczyszcza znaki specjalne zachowując polskie diakrytyki", () => {
    expect(sanitizeSearchPhrase("Zażółć gęślą")).toBe("Zażółć gęślą");
    expect(sanitizeSearchPhrase('Łódź: "Kraków"*')).toBe("Łódź Kraków");
    expect(sanitizeSearchPhrase(null as any)).toBe("");
    expect(sanitizeSearchPhrase("  \t  ")).toBe("");
  });

  it("łączy normalizację i czyszczenie w pełnym pipeline wyszukiwania", () => {
    // Typowy scenariusz: użytkownik wpisuje zapytanie z polskimi znakami i symbolami FTS5
    const raw = '  "Żółta" gęś*(Łódź)  ';
    const cleaned = sanitizeSearchPhrase(raw);
    const folded = foldPolish(cleaned);
    expect(folded).toBe("zolta ges lodz");
  });

  it("bezpiecznie obsługuje puste, jednoliterowe i same znaki specjalne zapytania", () => {
    // Puste lub białe znaki
    expect(foldPolish("")).toBe("");
    expect(foldPolish("   ")).toBe("");
    expect(sanitizeSearchPhrase("")).toBe("");
    expect(sanitizeSearchPhrase("   ")).toBe("");

    // Same znaki specjalne FTS5
    expect(sanitizeSearchPhrase('""')).toBe("");
    expect(sanitizeSearchPhrase("()")).toBe("");
    expect(sanitizeSearchPhrase("*")).toBe("");
    expect(sanitizeSearchPhrase("^")).toBe("");

    // Jednoliterowe zapytania
    expect(foldPolish("a")).toBe("a");
    expect(foldPolish("A")).toBe("a");
    expect(foldPolish("ą")).toBe("a");
    expect(sanitizeSearchPhrase("a")).toBe("a");
    expect(sanitizeSearchPhrase("A")).toBe("A");
  });
});
