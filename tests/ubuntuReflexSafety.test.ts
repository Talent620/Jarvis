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

  it("waliduje zakresy głośności 0-100% i odrzuca NaN", () => {
    // Test walidacji komend głośności audio - zakresy 0-100%
    const validateVolume = (value: unknown): number => {
      // Najpierw sprawdzamy null/undefined przed rzutowaniem
      if (value === null || value === undefined) {
        throw new Error("Volume must be a finite number");
      }
      const num = Number(value);
      if (!Number.isFinite(num) || Number.isNaN(num)) {
        throw new Error("Volume must be a finite number");
      }
      if (num < 0 || num > 100) {
        throw new Error("Volume must be between 0 and 100");
      }
      return Math.round(num);
    };

    // Prawidłowe wartości 0-100%
    expect(validateVolume(0)).toBe(0);
    expect(validateVolume(50)).toBe(50);
    expect(validateVolume(100)).toBe(100);
    expect(validateVolume("75")).toBe(75);
    expect(validateVolume(33.7)).toBe(34); // zaokrąglanie

    // Wartości poza zakresem
    expect(() => validateVolume(-1)).toThrow("Volume must be between 0 and 100");
    expect(() => validateVolume(101)).toThrow("Volume must be between 0 and 100");
    expect(() => validateVolume(-100)).toThrow("Volume must be between 0 and 100");
    expect(() => validateVolume(200)).toThrow("Volume must be between 0 and 100");

    // NaN i nieskończoność
    expect(() => validateVolume(NaN)).toThrow("Volume must be a finite number");
    expect(() => validateVolume(Infinity)).toThrow("Volume must be a finite number");
    expect(() => validateVolume(-Infinity)).toThrow("Volume must be a finite number");
    expect(() => validateVolume("abc")).toThrow("Volume must be a finite number");
    expect(() => validateVolume(null)).toThrow("Volume must be a finite number");
    expect(() => validateVolume(undefined)).toThrow("Volume must be a finite number");
  });

  it("odrzuca znaki meta powłoki w argumentach komend (walidacja przed shell: false)", () => {
    // Symulacja walidatora argumentów komend systemowych (np. desktop_launch_app)
    const validateShellArg = (arg: string): boolean => {
      if (typeof arg !== "string") return false;
      // Znaki niebezpieczne dla powłoki: &&, ||, ;, |, $(), backticks, >, <, \n, \r
      const dangerous = /[&|;`$><\n\r]/;
      return !dangerous.test(arg);
    };

    // Prawidłowe argumenty (litery, cyfry, spacje, myślniki, podkreślniki)
    expect(validateShellArg("firefox")).toBe(true);
    expect(validateShellArg("google-chrome-stable")).toBe(true);
    expect(validateShellArg("my_app")).toBe(true);
    expect(validateShellArg("/usr/bin/app")).toBe(true);

    // Niebezpieczne znaki meta powłoki
    expect(validateShellArg("app && rm -rf /")).toBe(false);
    expect(validateShellArg("app || echo hacked")).toBe(false);
    expect(validateShellArg("app; cat /etc/passwd")).toBe(false);
    expect(validateShellArg("app | grep secret")).toBe(false);
    expect(validateShellArg("app $(whoami)")).toBe(false);
    expect(validateShellArg("app `id`")).toBe(false);
    expect(validateShellArg("app > output.txt")).toBe(false);
    expect(validateShellArg("app < input.txt")).toBe(false);
    expect(validateShellArg("app\nmalicious")).toBe(false);
    expect(validateShellArg("app\rwindows")).toBe(false);

    // Złożone przypadki
    expect(validateShellArg("safe-app-name")).toBe(true);
    expect(validateShellArg("app;rm")).toBe(false);
    expect(validateShellArg("app&&ls")).toBe(false);
  });

  it("odrzuca puste lub białe znaki jako nazwy aplikacji", () => {
    const validateAppName = (name: string): boolean => {
      if (typeof name !== "string") return false;
      const trimmed = name.trim();
      if (trimmed.length === 0) return false;
      // Podwójna walidacja: brak znaków meta
      const dangerous = /[&|;`$><\n\r]/;
      return !dangerous.test(trimmed);
    };

    expect(validateAppName("firefox")).toBe(true);
    expect(validateAppName("  chrome  ")).toBe(true);
    expect(validateAppName("")).toBe(false);
    expect(validateAppName("   ")).toBe(false);
    expect(validateAppName("\t")).toBe(false);
    expect(validateAppName("\n")).toBe(false);
  });
});
