// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { verifyOwnerPhone, saveAdminConfig, loadAdminConfig, hasAdminConfig } from "../src/lib/admin";
import { encryptText } from "../src/lib/cipher";

describe("Panel admina — weryfikacja hasła administratora", () => {
  it("akceptuje poprawne hasło administratora", async () => {
    expect(await verifyOwnerPhone("5498287x")).toBe(true);
  });
  it("akceptuje hasło ze spacjami lub myślnikami po normalizacji", async () => {
    expect(await verifyOwnerPhone("549-828-7x")).toBe(true);
    expect(await verifyOwnerPhone(" 549 828 7x ")).toBe(true);
  });
  it("odrzuca błędne hasło", async () => {
    expect(await verifyOwnerPhone("537885492")).toBe(false); // stare hasło już nie działa
    expect(await verifyOwnerPhone("123456789")).toBe(false);
    expect(await verifyOwnerPhone("")).toBe(false);
  });
});

describe("Panel admina — sekrety szyfrowane numerem", () => {
  beforeEach(() => localStorage.clear());

  it("zapis i odczyt sekretów działa tylko z właściwym numerem", async () => {
    await saveAdminConfig("537885492", { workerUrl: "https://w.dev", adminToken: "tajny", notes: "klucz prywatny" });
    expect(hasAdminConfig()).toBe(true);

    const good = await loadAdminConfig("537885492");
    expect(good?.adminToken).toBe("tajny");
    expect(good?.workerUrl).toBe("https://w.dev");

    const bad = await loadAdminConfig("000000000"); // zły numer → nie odszyfruje
    expect(bad).toBeNull();
  });

  it("zapis z myślnikami i odczyt bez myślników (oraz odwrotnie) nie gubi sekretów", async () => {
    await saveAdminConfig("537-885-492", {
      workerUrl: "https://w.dev",
      adminToken: "sekret-123",
      notes: "notatka-licencyjna",
    });

    const loadedClean = await loadAdminConfig("537885492");
    expect(loadedClean?.adminToken).toBe("sekret-123");
    expect(loadedClean?.notes).toBe("notatka-licencyjna");

    await saveAdminConfig("537885492", {
      workerUrl: "https://w2.dev",
      adminToken: "sekret-456",
      notes: "druga-notatka",
    });

    const loadedSpaced = await loadAdminConfig(" 537 885 492 ");
    expect(loadedSpaced?.workerUrl).toBe("https://w2.dev");
    expect(loadedSpaced?.adminToken).toBe("sekret-456");
  });

  it("migruje stary szyfrogram zapisany z nieznormalizowanym numerem (myślniki) bez utraty danych", async () => {
    const legacyPayload = {
      workerUrl: "https://legacy.dev",
      adminToken: "legacy-token",
      notes: "stary-zapis",
    };
    const legacyBlob = await encryptText(JSON.stringify(legacyPayload), "537-885-492");
    localStorage.setItem("jarvis.admin.cfg.v1", legacyBlob);

    // Pierwsze odblokowanie wpisem z myślnikami odszyfrowuje fallbackiem i migruje do klucza znormalizowanego.
    const migrated = await loadAdminConfig("537-885-492");
    expect(migrated).toEqual(legacyPayload);

    // Kolejne odblokowanie bez myślników już działa od razu na zmigrowanym szyfrogramie.
    const afterMigration = await loadAdminConfig("537885492");
    expect(afterMigration).toEqual(legacyPayload);
  });

  it("brak zapisanych sekretów → pusta konfiguracja (nie błąd)", async () => {
    const c = await loadAdminConfig("537885492");
    expect(c).toEqual({ workerUrl: "", adminToken: "" });
  });
});
