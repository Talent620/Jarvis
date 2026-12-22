import { describe, expect, it } from "vitest";
import { redactDeep, safeEqual } from "../forge/security.mjs";
import { store } from "../src/lib/store";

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
});
