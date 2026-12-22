import { describe, expect, it } from "vitest";
import { sanitizeChildEnv } from "../forge/security.mjs";
import { getTurnTaintState, isHardRiskGuardBlocked, markUntrustedContext } from "../src/lib/permissions";
import { canonicalWindowModuleId, isWindowableModule, getWindowModuleMeta } from "../src/lib/windowRegistry";

describe("Bezpieczeństwo refleksów Ubuntu / X11 i tarczy uprawnień", () => {
  it("usuwa znane zmienne z kluczami API w sanitizeChildEnv", () => {
    const clean = sanitizeChildEnv({
      PATH: "/usr/bin",
      HOME: "/home/ubuntu",
      NVIDIA_API_KEY: "nvapi-fake-test-secret", // secret-scan-allow
      COHERE_API_KEY: "cohere-fake-test-secret", // secret-scan-allow
      DISPLAY: ":0",
    });
    expect(clean.PATH).toBe("/usr/bin");
    expect(clean.DISPLAY).toBe(":0");
    expect(clean.NVIDIA_API_KEY).toBeUndefined();
    expect(clean.COHERE_API_KEY).toBeUndefined();
  });

  it("oznacza skażony kontekst i udostępnia blokadę twardą RiskGuard", () => {
    markUntrustedContext("ocr-screen", false);
    const st = getTurnTaintState();
    expect(st.tainted).toBe(true);
    expect(typeof isHardRiskGuardBlocked).toBe("function");
  });

  it("poprawnie normalizuje identyfikatory modułów okien (canonicalWindowModuleId)", () => {
    // Pusty lub nieistniejący identyfikator -> null
    expect(canonicalWindowModuleId("")).toBeNull();
    expect(canonicalWindowModuleId("nieznany-modul")).toBeNull();

    // Znany identyfikator (przykład: 'forge' z aliasów lub katalogu)
    // Zakładamy istnienie 'forge' w katalogu na podstawie kodu windowRegistry.ts
    expect(canonicalWindowModuleId("forge")).toBe("forge");
    expect(canonicalWindowModuleId("FORGE")).toBe("forge"); // case-insensitive
  });

  it("sprawdza, czy moduł jest okienkowy (isWindowableModule)", () => {
    expect(isWindowableModule("forge")).toBe(true);
    expect(isWindowableModule("nieznany-modul")).toBe(false);
  });

  it("zwraca metadane modułu okna (getWindowModuleMeta)", () => {
    const meta = getWindowModuleMeta("forge");
    expect(meta).toBeDefined();
    expect(meta?.moduleId).toBe("forge");

    const unknownMeta = getWindowModuleMeta("nieznany-modul");
    expect(unknownMeta).toBeUndefined();
  });
});
