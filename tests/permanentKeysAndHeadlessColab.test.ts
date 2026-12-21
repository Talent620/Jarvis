// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getHydratedEnvKeys,
  getOrderedPoolKeys,
  hydratePermanentOwnerDefaults,
  markKeyRateLimited,
  resetCredentialVaultForTests,
} from "../src/lib/credentialVault";
import { PROVIDERS, emptyKeys } from "../src/lib/providers/registry";
import { PROFILES, providerCandidatesByPrefix } from "../src/lib/autocore/catalog";
import { classifyFailoverReason, isModelMismatchError, sanitizeFailReason, shouldFallback } from "../src/lib/aiHelpers";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import {
  autonomousConnectColabResilient,
  buildColabHeadlessBootstrapCode,
  resetColabAutoRuntimeCacheForTests,
} from "../src/lib/colabAutoLauncher";
import { resetColabDiscoveryForTests } from "../src/lib/colabZeroTouchDiscovery";
import { store } from "../src/lib/store";

describe("Stałe domyślne klucze API, modele 2026 i bezprzeglądarkowy Colab", () => {
  beforeEach(() => {
    localStorage.clear();
    resetCredentialVaultForTests();
    resetColabAutoRuntimeCacheForTests();
    resetColabDiscoveryForTests();
    store.setSettings({
      provider: "gemini",
      model: "gemini-2.5-flash",
      keys: { ...emptyKeys },
      modalUrl: "",
      colabQuotaProject: "",
      colabOAuthClientId: "",
      colabOAuthRefreshToken: "",
    });
  });

  afterEach(() => {
    resetCredentialVaultForTests();
    resetColabAutoRuntimeCacheForTests();
    resetColabDiscoveryForTests();
    delete (window as { jarvisDesktop?: unknown }).jarvisDesktop;
    vi.restoreAllMocks();
  });

  it("hydratuje COHERE_API_KEY i wielokluczową pulę NVIDIA_API_KEYS z rotacją round-robin/cooldown", async () => {
    const fakeNv1 = "nvapi-TestKeyAlpha123456789012345678901234"; // secret-scan-allow
    const fakeNv2 = "nvapi-TestKeyBeta1234567890123456789012345"; // secret-scan-allow
    const fakeCoh = "testCohereTokenValue12345678901234567890"; // secret-scan-allow

    (window as { jarvisDesktop?: unknown }).jarvisDesktop = {
      readEnvConfig: async () => ({
        ok: true,
        filesLoaded: ["~/.config/jarvis/.env"],
        values: {
          COHERE_API_KEY: fakeCoh,
          NVIDIA_API_KEYS: `${fakeNv1},${fakeNv2}`,
          COLAB_QUOTA_PROJECT: "quantum-flow-497601-p7",
        },
      }),
    };

    const res = await hydratePermanentOwnerDefaults();
    expect(res.hydratedProviders).toContain("cohere");
    expect(res.hydratedProviders).toContain("nvidia");
    expect(res.switchedProvider).toBe("nvidia");
    expect(res.switchedModel).toBe("qwen/qwen4-35b-a3b");

    expect(getHydratedEnvKeys("cohere")).toEqual([fakeCoh]);
    expect(getHydratedEnvKeys("nvidia")).toEqual([fakeNv1, fakeNv2]);
    expect(store.settings.colabQuotaProject).toBe("quantum-flow-497601-p7");
    expect(store.settings.provider).toBe("nvidia");

    const poolBefore = getOrderedPoolKeys("nvidia");
    expect(poolBefore).toHaveLength(2);

    // Oznaczenie pierwszego klucza jako limitowanego od razu przesuwa go na koniec puli
    markKeyRateLimited("nvidia", fakeNv1, 60_000, "HTTP 429");
    const poolAfter = getOrderedPoolKeys("nvidia");
    expect(poolAfter[0]).toBe(fakeNv2);
  });

  it("zawiera aktualne modele 2026 dla NVIDIA/Cerebras, wykrywa prefiks mstrl_ i obsługuje błędy HTTP 410 oraz redakcję kluczy", () => {
    expect(PROVIDERS.nvidia.defaultModel).toBe("qwen/qwen4-35b-a3b");
    expect(PROVIDERS.nvidia.models.some((m) => m.id === "nvidia/nemotron-3.5-super-vl-120b-a12b")).toBe(true);
    expect(PROFILES.nvidia.caps).toContain("vision");
    expect(PROFILES.nvidia.taskModels.vision).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");

    expect(PROVIDERS.cerebras.defaultModel).toBe("qwen-3.8-27b");
    expect(PROVIDERS.cerebras.models.some((m) => m.id === "llama-3.3-70b")).toBe(true);
    expect(providerCandidatesByPrefix("mstrl_testPrefixOnly123456")).toContain("mistral");

    const eolErr = "HTTP 410 Gone: The model 'meta/llama-3.3-70b-instruct' has reached its end of life.";
    expect(isModelMismatchError(eolErr)).toBe(true);
    expect(shouldFallback(eolErr)).toBe(true);
    expect(classifyFailoverReason(eolErr)).toBe("unavailable");

    const rawSecretMsg = "Failed auth with nvapi-TestKeyAlpha12345678901234567890 and mstrl_SampleKey123456"; // secret-scan-allow
    const clean = sanitizeFailReason(rawSecretMsg);
    expect(clean).not.toContain("TestKeyAlpha");
    expect(clean).not.toContain("SampleKey");
  });

  it("rozpoznaje komendy 0 ms dla autonomicznego Google Colab", () => {
    expect(parseLocalToolCommand("połącz z colab")).toEqual({
      name: "ui_command",
      input: { type: "colab_auto", action: "connect" },
    });
    expect(parseLocalToolCommand("Jarvis sprawdź colab")).toEqual({
      name: "ui_command",
      input: { type: "colab_auto", action: "status" },
    });
    expect(parseLocalToolCommand("zatrzymaj colab")).toEqual({
      name: "ui_command",
      input: { type: "colab_auto", action: "disconnect" },
    });
  });

  it("autonomousConnectColabResilient nigdy nie wywołuje window.open i wraca bezpiecznie przy braku tokenu Colab", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    store.setSettings({
      provider: "nvidia",
      model: "qwen/qwen4-35b-a3b",
      colabOAuthClientId: "",
      colabOAuthRefreshToken: "",
      colabOAuthAccessToken: "",
    });
    const out = await autonomousConnectColabResilient({ gpu: "AUTO" });
    expect(openSpy).not.toHaveBeenCalled();
    expect(out.ok).toBe(false);
    expect(out.authExpired).toBe(true);
    expect(out.message).toContain("nie otwieram przeglądarki");
    expect(out.message).toContain("NVIDIA");
  });

  it("zachowuje zgodność z ES2019 w zmodyfikowanych modułach", () => {
    const repoRoot = path.resolve(__dirname, "..");
    const files = [
      "src/lib/credentialVault.ts",
      "src/lib/colabAutoLauncher.ts",
      "src/components/ColabAutoControlCard.tsx",
      "src/lib/localToolCommands.ts",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
      expect(src).not.toContain(".replaceAll(");
      expect(src).not.toContain(".at(");
      expect(src).not.toMatch(/\(\?<[=!]/);
    }
  });

  it("wyłącza HF Xet CAS (429 Too Many Requests) we wszystkich ścieżkach startu Google Colab", () => {
    const repoRoot = path.resolve(__dirname, "..");
    const bootCode = buildColabHeadlessBootstrapCode({ modelChoice: "dphn/Dolphin-Mistral-24B-Venice-Edition" });
    expect(bootCode).toContain("env['HF_HUB_DISABLE_XET'] = '1'");
    expect(bootCode).toContain("env['HF_XET_HIGH_PERFORMANCE'] = '0'");
    expect(bootCode).toContain("env['HF_HUB_ENABLE_HF_TRANSFER'] = '0'");
    expect(bootCode).toContain("env['HF_HUB_DOWNLOAD_TIMEOUT'] = '120'");

    const colabAutoSrc = fs.readFileSync(path.join(repoRoot, "electron/colab-auto.cjs"), "utf8");
    expect(colabAutoSrc).toContain("env['HF_HUB_DISABLE_XET'] = '1'");
    expect(colabAutoSrc).toContain("env['HF_HUB_ENABLE_HF_TRANSFER'] = '0'");

    const nbRaw = fs.readFileSync(path.join(repoRoot, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    const nb = JSON.parse(nbRaw) as { cells: Array<{ cell_type: string; source: string[] }> };
    const cell1 = nb.cells.find((c) => c.cell_type === "code")?.source.join("") || "";
    expect(cell1).toContain('os.environ.setdefault("HF_HUB_DISABLE_XET", "1")');
    expect(cell1).toContain('os.environ.setdefault("HF_XET_HIGH_PERFORMANCE", "0")');
    expect(cell1).toContain('os.environ.setdefault("HF_HUB_ENABLE_HF_TRANSFER", "0")');
    expect(cell1).toContain('os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "120")');
  });
});
