import { describe, expect, it } from "vitest";
import { sanitizeChildEnv } from "../forge/security.mjs";
import { getTurnTaintState, isHardRiskGuardBlocked, markUntrustedContext } from "../src/lib/permissions";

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
});
