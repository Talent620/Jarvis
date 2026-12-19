/**
 * JARVIS 7.0 Ultimate Verification Suite:
 * 1. Main-process `.env` Vault isolation (Zero-Renderer-Leak), scrubLeakedKeys & exact-substring redaction
 * 2. Bezprefiksowe klucze Mistral/Cohere (`isValidApiKeyFormat`)
 * 3. `BILLING_QUARANTINE` dla HTTP 402/403 vs krótki cooldown 429 + `retestQuarantinedKey`
 * 4. Normalizacja `tool_calls` (NVIDIA `reasoning_content` -> Cohere Command-A)
 * 5. Odblokowane `visionRouting` dla NVIDIA NIM
 * 6. Tarcza `untrustedContext` (CaMeL) nawet w profilu `UNRESTRICTED`
 * 7. Chaos Failover, uczciwy `autopilotStatus` i komendy 0 ms (`chaos failover`, `oko inżyniera`)
 * 8. Strażnik regresji ES2019 & brak Mojibake w zmodyfikowanych plikach
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { PROVIDERS, isValidApiKeyFormat } from "../src/lib/providers/registry";
import { encodeFloat32ToWavBase64 } from "../src/lib/transcribe";
import {
  isKeyBillingQuarantined,
  markKeyBillingQuarantine,
  markKeyRateLimited,
  resetCredentialVaultForTests,
  retestQuarantinedKey,
} from "../src/lib/credentialVault";
import { normalizeToolMessagesForProvider } from "../src/lib/providers/electronBridge";
import { VISION_ROUTABLE, providerSupportsVision } from "../src/lib/autocore/catalog";
import { clearTurnTaint, isUnrestrictedAutoAllowed, markUntrustedContext } from "../src/lib/permissions";
import { store } from "../src/lib/store";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { computeAutopilotBadge } from "../src/lib/autopilotStatus";
import { resetBrainTelemetryForTests, triggerChaosFailoverTest } from "../src/lib/brainTelemetryAndChaos";

const require = createRequire(import.meta.url);
const mainVault = require("../electron/main-env-vault.cjs") as {
  VAULT_HANDLE_PREFIX: string;
  createMainEnvVault: (opts?: { envFiles?: string[]; processEnv?: Record<string, string> }) => {
    reload: () => {
      ok: boolean;
      values: Record<string, string>;
      vaultMeta: Record<string, { hasKey: boolean; poolSize: number; handles: string[]; maskedHints: string[]; keyHashesSha256: string[] }>;
    };
    resolveKeyByHandle: (handle: string) => { provider: string; slot: number; secret: string } | null;
    scrubLeakedKeys: (keysMap: Record<string, string>, userDataDir?: string) => {
      cleanedKeys: Record<string, string>;
      scrubbedCount: number;
      cleanedFiles: string[];
    };
    redactText: (text: string) => string;
  };
  injectVaultHeaders: (url: string, headers: Record<string, string>, authToken: string, vault: unknown) => Record<string, string>;
  ensureRamRuntimeDir: (sub?: string) => { dir: string; inRam: boolean; cleanupOlderThan: (ms?: number) => number };
  inspectCpuCapabilities: (cpuInfo?: string) => { hasAvx2: boolean; hasAvx: boolean; safeForAvx2Binaries: boolean; recommendation: string };
};

afterEach(() => {
  clearTurnTaint();
  resetBrainTelemetryForTests();
  resetCredentialVaultForTests();
});

describe("Faza 2.1 & 2.2: Main Env Vault (Zero-Renderer-Leak) i Exact-Substring Redaction", () => {
  it("izoluje surowe klucze z .env w main, wydaje uchwyty i redaguje podciągi >= 10 znaków (w tym bezprefiksowe)", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-vault-test-"));
    try {
      const envPath = path.join(tmpDir, ".env");
      const rawNv1 = "nvapi-TestSecretAlpha1234567890";
      const rawNv2 = "nvapi-TestSecretBeta0987654321";
      const rawCohereNoPrefix = "FakeCohereNoPrefixUnitTestKey00000012345";
      const rawMistralNoPrefix = "abcde12345FGHIJ67890klmnoPQRSTUV";

      fs.writeFileSync(
        envPath,
        [
          `NVIDIA_API_KEYS=${rawNv1},${rawNv2}`,
          `COHERE_API_KEY=${rawCohereNoPrefix}`,
          `MISTRAL_API_KEY=${rawMistralNoPrefix}`,
          "COLAB_QUOTA_PROJECT=quantum-flow-497601-p7",
        ].join("\n"),
        { encoding: "utf8", mode: 0o600 },
      );

      const vault = mainVault.createMainEnvVault({ envFiles: [envPath], processEnv: {} });
      const payload = vault.reload();

      expect(payload.ok).toBe(true);
      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain(rawNv1);
      expect(serialized).not.toContain(rawNv2);
      expect(serialized).not.toContain(rawCohereNoPrefix);
      expect(serialized).not.toContain(rawMistralNoPrefix);
      expect(payload.values.COLAB_QUOTA_PROJECT).toBe("quantum-flow-497601-p7");
      expect(payload.vaultMeta.nvidia.poolSize).toBe(2);
      expect(payload.vaultMeta.nvidia.handles[0]).toBe(`${mainVault.VAULT_HANDLE_PREFIX}nvidia:0`);
      expect(payload.vaultMeta.cohere.handles[0]).toBe(`${mainVault.VAULT_HANDLE_PREFIX}cohere:0`);

      // Wstrzyknięcie nagłówka Authorization odbywa się wyłącznie po stronie main
      const headers = mainVault.injectVaultHeaders(
        new URL("https://integrate.api.nvidia.com/v1/chat/completions") as unknown as string,
        { "Content-Type": "application/json", Authorization: `Bearer ${mainVault.VAULT_HANDLE_PREFIX}nvidia:1` },
        `${mainVault.VAULT_HANDLE_PREFIX}nvidia:1`,
        vault,
      );
      expect(headers.authorization || headers.Authorization).toBe(`Bearer ${rawNv2}`);

      // Dokładne wycinanie podciągów sekretu (>= 10 znaków) bez polegania wyłącznie na prefiksach
      const leakedLog = `Błąd upstream dla kluczy ${rawCohereNoPrefix} oraz ${rawMistralNoPrefix} przy połączeniu`;
      const redacted = vault.redactText(leakedLog);
      expect(redacted).not.toContain(rawCohereNoPrefix);
      expect(redacted).not.toContain(rawMistralNoPrefix);
      expect(redacted).toContain("[REDACTED]");

      // Migracja scrubLeakedKeys czyści zarówno localStorage jak i backup JSON w userData
      const userDataDir = path.join(tmpDir, "userdata");
      fs.mkdirSync(userDataDir, { recursive: true });
      const backupFile = path.join(userDataDir, "jarvis-settings-backup.json");
      fs.writeFileSync(backupFile, JSON.stringify({ keys: { nvidia: rawNv1, mistral: rawMistralNoPrefix } }), "utf8");

      const scrubRes = vault.scrubLeakedKeys(
        {
          nvidia: `${rawNv1}\nnvapi-ManualOwnerEnteredKey12345`,
          cohere: rawCohereNoPrefix,
        },
        userDataDir,
      );
      expect(scrubRes.scrubbedCount).toBeGreaterThanOrEqual(2);
      expect(scrubRes.cleanedKeys.nvidia).toBe("nvapi-ManualOwnerEnteredKey12345");
      expect(scrubRes.cleanedKeys.cohere).toBe("");
      expect(scrubRes.cleanedFiles).toContain("jarvis-settings-backup.json");
      expect(fs.readFileSync(backupFile, "utf8")).not.toContain(rawMistralNoPrefix);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("akceptuje bezprefiksowe klucze produkcyjne Mistral i Cohere oraz uchwyty sejfu w isValidApiKeyFormat", () => {
    expect(isValidApiKeyFormat("FakeMistralNoPrefixUnitTestKey00000001234", "mistral")).toBe(true);
    expect(isValidApiKeyFormat("FakeCohereNoPrefixUnitTestKey000000001234", "cohere")).toBe(true);
    expect(isValidApiKeyFormat("__jarvis_main_vault__:nvidia:0", "nvidia")).toBe(true);
    expect(isValidApiKeyFormat("short", "nvidia")).toBe(false);
  });

  it("tworzy bezpieczny katalog RAM `/dev/shm/jarvis-runtime` (0700) i wykrywa brak AVX2 bez SIGILL", () => {
    const rt = mainVault.ensureRamRuntimeDir("asr-test");
    expect(fs.existsSync(rt.dir)).toBe(true);
    if (fs.existsSync("/dev/shm")) {
      expect(rt.dir.startsWith("/dev/shm/jarvis-runtime")).toBe(true);
      expect(rt.inRam).toBe(true);
    }
    const mode = fs.statSync(rt.dir).mode & 0o777;
    expect(mode).toBe(0o700);
    fs.rmSync(rt.dir, { recursive: true, force: true });

    const i53570s = mainVault.inspectCpuCapabilities("flags : fpu vme de sse4_1 sse4_2 xsave avx rdrand");
    expect(i53570s.hasAvx).toBe(true);
    expect(i53570s.hasAvx2).toBe(false);
    expect(i53570s.safeForAvx2Binaries).toBe(false);
    expect(i53570s.recommendation).toBe("no-avx2-safe-fallback");
  });
});

describe("Faza 2.3–2.10: Billing Quarantine, Normalizacja Tool-Calls, Wizja NVIDIA i CaMeL", () => {
  it("rozróżnia kwarantannę 402/403 (BILLING_QUARANTINE) od chwilowego 429 i pozwala na retestQuarantinedKey", () => {
    const testKey = "csk-test-billing-402-quarantine-998877"; // secret-scan-allow: fikcyjny klucz testowy do kwarantanny rozliczeń
    const rateKey = "nvapi-test-rate-limit-429-112233";

    markKeyBillingQuarantine("cerebras", testKey, 402, "HTTP 402 Payment Required");
    expect(isKeyBillingQuarantined("cerebras", testKey)).toBe(true);

    markKeyRateLimited("nvidia", rateKey, 60_000, "HTTP 429");
    expect(isKeyBillingQuarantined("nvidia", rateKey)).toBe(false);

    const cleared = retestQuarantinedKey("cerebras", testKey);
    expect(cleared).toBe(1);
    expect(isKeyBillingQuarantined("cerebras", testKey)).toBe(false);
  });

  it("normalizuje historię tool_calls z NVIDIA (usuwa reasoning_content) dla Cohere command-a-03-2025", () => {
    const nvidiaHistory = [
      { role: "user" as const, content: "Sprawdź parametry komputera" },
      {
        role: "assistant" as const,
        content: "",
        reasoning_content: "Myślę nad narzędziem...",
        tool_calls: [
          { id: "call_1", type: "function" as const, function: { name: "hardware_health", arguments: "{}" } },
        ],
      },
      {
        role: "tool" as const,
        tool_call_id: "call_1",
        name: "hardware_health",
        content: "{\"ramMb\":8192}",
      },
    ];

    const cohereMsgs = normalizeToolMessagesForProvider(nvidiaHistory, "cohere");
    expect(cohereMsgs).toHaveLength(3);
    expect((cohereMsgs[1] as unknown as Record<string, unknown>).reasoning_content).toBeUndefined();
    expect((cohereMsgs[2] as unknown as Record<string, unknown>).name).toBeUndefined();
    expect(cohereMsgs[2].tool_call_id).toBe("call_1");
    expect(typeof cohereMsgs[2].content).toBe("string");
  });

  it("utrzymuje odblokowane visionRouting dla NVIDIA NIM", () => {
    expect(VISION_ROUTABLE.has("nvidia")).toBe(true);
    expect(providerSupportsVision("nvidia")).toBe(true);
  });

  it("egzekwuje kwarantannę `untrustedContext` przed narzędziami powłoki nawet w profilu UNRESTRICTED", () => {
    const prevProfile = store.settings.autonomyProfile;
    const prevConsent = store.settings.requireConsentAlways;
    try {
      store.setSettings({ autonomyProfile: "UNRESTRICTED", requireConsentAlways: false });
      expect(isUnrestrictedAutoAllowed("desktop_command", { cmd: "echo ok" })).toBe(true);

      markUntrustedContext("ocr_screen", false);
      expect(isUnrestrictedAutoAllowed("desktop_command", { cmd: "echo ok" })).toBe(false);
      expect(isUnrestrictedAutoAllowed("system_terminal", { command: "ls" })).toBe(false);
      expect(isUnrestrictedAutoAllowed("desktop_files_write", { path: "/tmp/x", content: "a" })).toBe(false);
    } finally {
      store.setSettings({ autonomyProfile: prevProfile, requireConsentAlways: prevConsent });
      clearTurnTaint();
    }
  });
});

describe("Faza 2.4 & 3: Autopilot Status, Showstopper Chaos Failover i Komendy 0 ms", () => {
  it("nie pokazuje zielonego Colab GPU Connected, gdy ruch spadł na chmurę zapasową", () => {
    const badge = computeAutopilotBadge({
      online: true,
      colab: { state: "online", url: "https://mock.trycloudflare.com", model: "qwen", latencyMs: 120 },
      provider: "nvidia",
      tier: "TIER1_FREE_SOTA",
    });
    expect(badge.text).not.toContain("Colab GPU Connected");
    expect(badge.text).toContain("NVIDIA");
  });

  it("mierzy Chaos Failover z natychmiastowym przejęciem bez przerywania odpowiedzi", async () => {
    const report = await triggerChaosFailoverTest({
      cutoffDurationMs: 1000,
      probeFn: async (targetProvider, targetModel) =>
        `Przejęto awaryjnie przez ${targetProvider} (${targetModel})`,
    });
    expect(report.ok).toBe(true);
    expect(report.switchLatencyMs).toBeGreaterThanOrEqual(1);
    expect(report.responsePreview).toContain("Przejęto awaryjnie");
  });

  it("rozpoznaje polskie komendy 0 ms dla Chaos Failover i Oka Inżyniera", () => {
    expect(parseLocalToolCommand("chaos failover")).toEqual({ name: "ui_command", input: { type: "chaos_failover" } });
    expect(parseLocalToolCommand("test odporności")).toEqual({ name: "ui_command", input: { type: "chaos_failover" } });
    expect(parseLocalToolCommand("oko inżyniera")).toEqual({ name: "ui_command", input: { type: "engineer_eye" } });
    expect(parseLocalToolCommand("spójrz na pulpit")).toEqual({ name: "ui_command", input: { type: "engineer_eye" } });
  });

  it("udostępnia flagowy model NVIDIA 550B Ultra i koduje poprawne audio RIFF/WAVE base64 dla Omni Audio STT", () => {
    const hasUltra550B = PROVIDERS.nvidia.models.some((m) => m.id === "nvidia/nemotron-3-ultra-550b-a55b");
    expect(hasUltra550B).toBe(true);

    const samples = new Float32Array(1600);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i * 0.1) * 0.25;
    const b64 = encodeFloat32ToWavBase64(samples, 16000);
    const buf = Buffer.from(b64, "base64");
    expect(buf.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(buf.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(buf.length).toBe(44 + samples.length * 2);
  });

  it("chroni zmodyfikowane pliki src/ przed Mojibake i konstrukcjami spoza ES2019", () => {
    const filesToCheck = [
      "src/lib/actionOutcome.ts",
      "src/lib/autopilotStatus.ts",
      "src/lib/brainTelemetryAndChaos.ts",
      "src/lib/providers/electronBridge.ts",
      "src/components/ShowcaseWorkspace.tsx",
      "src/lib/localToolCommands.ts",
    ];
    for (const rel of filesToCheck) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(code, `Mojibake w ${rel}`).not.toMatch(/ðŸ|Ã…|Ã³|Ä…|Ä‡|Å‚|Å›|Å¼|Åº/);
      expect(code, `.replaceAll() spoza ES2019 w ${rel}`).not.toContain(".replaceAll(");
      expect(code, `.at() spoza ES2019 w ${rel}`).not.toMatch(/\w+\.at\(/);
      expect(code, `lookbehind spoza ES2019 w ${rel}`).not.toMatch(/\(\?<[=!]/);
    }
  });
});
