// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { redactDeep, safeEqual } from "../forge/security.mjs";
import { store, readResilientJson, normalizeData } from "../src/lib/store";
import type { AppData } from "../src/types";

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

    // 5. Przypadek brzegowy: pusty plik JSON
    localStorage.setItem(key, "");
    const resultEmpty = readResilientJson(key, fallback);
    expect(resultEmpty).toEqual(fallback);

    // Sprzątanie
    localStorage.removeItem(key);
    localStorage.removeItem(`${key}.corrupt`);
    localStorage.removeItem(`${key}.bak`);
  });

  it("normalizeData handles null and wrong types for collections and world", () => {
    // Test dla null/złych typów w kolekcjach
    const bad = { tasks: null, leads: undefined, notes: "zepsute", financeProjects: 5 } as unknown as AppData;
    const d = normalizeData(bad);
    expect(Array.isArray(d.tasks)).toBe(true);
    expect(Array.isArray(d.leads)).toBe(true);
    expect(Array.isArray(d.notes)).toBe(true);
    expect(Array.isArray(d.financeProjects)).toBe(true);
    // po normalizacji można bezpiecznie operować
    expect(() => d.tasks.unshift({ id: "1", title: "x", done: false, createdAt: 0 } as never)).not.toThrow();

    // Test naprawy uszkodzonego world (brak relations/entities)
    const d1 = normalizeData({ world: { entities: [{ id: "a" }] } } as unknown as AppData);
    expect(Array.isArray(d1.world!.relations)).toBe(true);
    expect(Array.isArray(d1.world!.entities)).toBe(true);
    const d2 = normalizeData({ world: null } as unknown as AppData);
    expect(d2.world).toEqual({ entities: [], relations: [] });

    // Test idempotentności - poprawnych danych nie psuje
    const ok = normalizeData({ tasks: [{ id: "1" }], world: { entities: [], relations: [] } } as unknown as AppData);
    expect(ok.tasks).toHaveLength(1);
  });
});
