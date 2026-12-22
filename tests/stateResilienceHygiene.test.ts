// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { redactDeep, safeEqual } from "../forge/security.mjs";
import { store, readResilientJson } from "../src/lib/store";

describe("Higiena stanu, odporny JSON i redakcja sekretów", () => {
  it("redaguje znane prefiksy tokenów oraz bezpiecznie porównuje ciągi w safeEqual", () => {
    const fakeKey = "nvapi-" + "a".repeat(32); // secret-scan-allow
    const out = redactDeep({ nested: { header: `Bearer ${fakeKey}`, ok: true } }).value;
    expect(JSON.stringify(out)).not.toContain(fakeKey);
    expect(out.nested.ok).toBe(true);
    expect(safeEqual("abc123", "abc123")).toBe(true);
    expect(safeEqual("abc123", "abc124")).toBe(false);
    expect(safeEqual("short", "much-longer")).toBe(false);
  });

  it("zachowuje strukturę ustawień w store bez wyjątków", () => {
    expect(store.settings).toBeTruthy();
    expect(typeof store.settings.keys).toBe("object");
  });

  it("readResilientJson przenosi uszkodzony JSON do .corrupt i odzyskuje z .bak", () => {
    const key = "test.resilient.state";
    const fallback = { status: "default", count: 0 };

    // 1. Uszkodzony JSON w głównym kluczu
    localStorage.setItem(key, "{invalid json");
    localStorage.setItem(`${key}.bak`, JSON.stringify({ status: "recovered", count: 42 }));

    const result = readResilientJson(key, fallback);

    // 2. Weryfikacja odzysku z kopii zapasowej
    expect(result.status).toBe("recovered");
    expect(result.count).toBe(42);

    // 3. Weryfikacja kwarantanny .corrupt
    expect(localStorage.getItem(`${key}.corrupt`)).toBe("{invalid json");

    // 4. Przypadek brzegowy: brak .bak przy uszkodzonym głównym kluczu
    localStorage.removeItem(`${key}.bak`);
    const resultNoBak = readResilientJson(key, fallback);
    expect(resultNoBak).toEqual(fallback);

    // Sprzątanie
    localStorage.removeItem(key);
    localStorage.removeItem(`${key}.corrupt`);
    localStorage.removeItem(`${key}.bak`);
  });
});
