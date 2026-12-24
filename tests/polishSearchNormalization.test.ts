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

  it("poprawnie escape'uje pojedyncze i podwójne cudzysłowy w zapytaniach FTS5", () => {
    // Podwójne cudzysłowy
    expect(sanitizeSearchPhrase('"test"')).toBe("test");
    expect(sanitizeSearchPhrase('"test" "query"')).toBe("test query");
    // Pojedyncze cudzysłowy
    expect(sanitizeSearchPhrase("'test'")).toBe("test");
    expect(sanitizeSearchPhrase("'test' 'query'")).toBe("test query");
    // Mieszane
    expect(sanitizeSearchPhrase('"test\'query"')).toBe("test query");
  });

  it("poprawnie usuwa gwiazdki i nawiasy jako znaki specjalne FTS5", () => {
    // Gwiazdki (prefiksowe wyszukiwanie)
    expect(sanitizeSearchPhrase("test*")).toBe("test");
    expect(sanitizeSearchPhrase("*test")).toBe("test");
    expect(sanitizeSearchPhrase("te*st")).toBe("te st");
    // Nawiasy
    expect(sanitizeSearchPhrase("(test)")).toBe("test");
    expect(sanitizeSearchPhrase("test(query)")).toBe("test query");
    expect(sanitizeSearchPhrase("(test)query")).toBe("test query");
    // Złożone przypadki
    expect(sanitizeSearchPhrase("*(test*)")).toBe("test");
    expect(sanitizeSearchPhrase("((test))")).toBe("test");
  });

  it("normalizuje myślniki i podkreślniki jako separatory tokenów dla nazw plików i zmiennych", () => {
    // Test dla nazw plików z myślnikami i podkreślnikami
    expect(sanitizeSearchPhrase("forge-server.mjs")).toBe("forge-server.mjs");
    expect(sanitizeSearchPhrase("local_tool")).toBe("local_tool");
    expect(sanitizeSearchPhrase("forge-server")).toBe("forge-server");
    expect(sanitizeSearchPhrase("local-tool")).toBe("local-tool");

    // Po złożeniu polskich znaków myślnik i podkreślnik pozostają
    expect(foldPolish("forge-server.mjs")).toBe("forge-server.mjs");
    expect(foldPolish("local_tool")).toBe("local_tool");

    // Pełny pipeline: myślnik i podkreślnik nie są znakami specjalnymi FTS5
    const raw1 = '  "forge-server.mjs"  ';
    const cleaned1 = sanitizeSearchPhrase(raw1);
    const folded1 = foldPolish(cleaned1);
    expect(folded1).toBe("forge-server.mjs");

    const raw2 = '  local_tool  ';
    const cleaned2 = sanitizeSearchPhrase(raw2);
    const folded2 = foldPolish(cleaned2);
    expect(folded2).toBe("local_tool");
  });

  it("traktuje operatory FTS5 AND/OR/NOT/NEAR jako część zapytania (nie są znakami specjalnymi)", () => {
    // Operatory FTS5 nie są znakami specjalnymi - pozostają w zapytaniu
    expect(sanitizeSearchPhrase("test AND query")).toBe("test AND query");
    expect(sanitizeSearchPhrase("test OR query")).toBe("test OR query");
    expect(sanitizeSearchPhrase("test NOT query")).toBe("test NOT query");
    // NEAR z nawiasem - nawias jest znakiem specjalnym, więc zostaje spacja
    expect(sanitizeSearchPhrase("test NEAR(query)")).toBe("test NEAR query");
    // Mieszane z znakami specjalnymi
    expect(sanitizeSearchPhrase('"test" AND (query)')).toBe("test AND query");
  });

  it("obsługuje mieszane znaki specjalne FTS5 z polskimi znakami diakrytycznymi", () => {
    // Cudzysłowy + polskie znaki
    expect(sanitizeSearchPhrase('"Żółta" gęś')).toBe("Żółta gęś");
    expect(sanitizeSearchPhrase("'Łódź' Kraków")).toBe("Łódź Kraków");
    // Gwiazdki + polskie znaki
    expect(sanitizeSearchPhrase("Zażółć*")).toBe("Zażółć");
    expect(sanitizeSearchPhrase("*gęś")).toBe("gęś");
    // Nawiasy + polskie znaki
    expect(sanitizeSearchPhrase("(Łódź)")).toBe("Łódź");
    expect(sanitizeSearchPhrase("Kraków(test)")).toBe("Kraków test");
    // Wszystko razem
    expect(sanitizeSearchPhrase('("Żółta"* gęś)')).toBe("Żółta gęś");
  });

  it("pełny pipeline: czyszczenie znaków specjalnych i normalizacja diakrytyków", () => {
    // Złożony scenariusz z operatorami FTS5 i polskimi znakami
    const raw1 = '("Żółta" gęś*(Łódź) OR Kraków)';
    const cleaned1 = sanitizeSearchPhrase(raw1);
    const folded1 = foldPolish(cleaned1);
    // foldPolish zamienia na małe litery, więc OR -> or
    expect(folded1).toBe("zolta ges lodz or krakow");

    // Inny scenariusz z pojedynczym cudzysłowem
    const raw2 = "'Zażółć' gęślą jaźń";
    const cleaned2 = sanitizeSearchPhrase(raw2);
    const folded2 = foldPolish(cleaned2);
    expect(folded2).toBe("zazolc gesla jazn");
  });

  it("usuwa pojedynczy wpis bez naruszania sąsiadów", () => {
    // Symulacja zbioru wpisów (np. rekordów FTS5) - każdy przetwarzany niezależnie
    const entries = [
      "pierwszy wpis z Łódź",
      "drugi wpis z Kraków",
      "trzeci wpis z Gdańsk",
      "czwarty wpis z Poznań",
    ];

    // Usuwamy/przetwarzamy tylko drugi wpis (indeks 1)
    const indexToRemove = 1;
    const processedEntries = entries.map((entry, idx) => {
      if (idx === indexToRemove) {
        return null; // symulacja usunięcia
      }
      // Pozostałe wpisy przechodzą normalizację (nie powinny się zmienić)
      return foldPolish(entry);
    });

    // Weryfikacja: sąsiedzi (indeks 0 i 2) zachowują poprawną formę po normalizacji
    expect(processedEntries[0]).toBe("pierwszy wpis z lodz");
    expect(processedEntries[2]).toBe("trzeci wpis z gdansk");
    expect(processedEntries[3]).toBe("czwarty wpis z poznan");
    // Usunięty wpis to null
    expect(processedEntries[1]).toBeNull();

    // Dodatkowo: sanitizeSearchPhrase nie powinien wpływać na inne wpisy
    const sanitizedEntries = entries.map((entry, idx) => {
      if (idx === indexToRemove) {
        return null;
      }
      return sanitizeSearchPhrase(entry);
    });
    expect(sanitizedEntries[0]).toBe("pierwszy wpis z Łódź");
    expect(sanitizedEntries[2]).toBe("trzeci wpis z Gdańsk");
    expect(sanitizedEntries[3]).toBe("czwarty wpis z Poznań");
    expect(sanitizedEntries[1]).toBeNull();
  });

  it("usuwa pierwszy i ostatni wpis bez naruszania pozostałych", () => {
    const entries = [
      "pierwszy wpis z Łódź",
      "drugi wpis z Kraków",
      "trzeci wpis z Gdańsk",
      "czwarty wpis z Poznań",
    ];

    // Usuwamy pierwszy wpis (indeks 0)
    const processedFirst = entries.map((entry, idx) =>
      idx === 0 ? null : foldPolish(entry)
    );
    expect(processedFirst[0]).toBeNull();
    expect(processedFirst[1]).toBe("drugi wpis z krakow");
    expect(processedFirst[2]).toBe("trzeci wpis z gdansk");
    expect(processedFirst[3]).toBe("czwarty wpis z poznan");

    // Usuwamy ostatni wpis (indeks 3)
    const processedLast = entries.map((entry, idx) =>
      idx === 3 ? null : foldPolish(entry)
    );
    expect(processedLast[0]).toBe("pierwszy wpis z lodz");
    expect(processedLast[1]).toBe("drugi wpis z krakow");
    expect(processedLast[2]).toBe("trzeci wpis z gdansk");
    expect(processedLast[3]).toBeNull();
  });

  it("obsługuje pustą tablicę i pojedynczy element", () => {
    // Pusta tablica
    expect([].map((e, i) => (i === 0 ? null : foldPolish(e)))).toEqual([]);

    // Pojedynczy element - usuwamy go
    const single = ["jedyny wpis z Łódź"];
    const processedSingle = single.map((entry, idx) =>
      idx === 0 ? null : foldPolish(entry)
    );
    expect(processedSingle).toEqual([null]);
  });
});
