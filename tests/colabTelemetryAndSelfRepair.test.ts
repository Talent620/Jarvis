import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearColabTelemetry,
  estimateGpuRateCuPerHour,
  getColabBudgetConfig,
  getColabUsageSummary,
  recordColabHealthSample,
  recordColabInferenceCall,
  setColabBudgetConfig,
} from "../src/lib/colabTelemetry";
import {
  applyQuickSetupProfile,
  auditAndWakePlatform,
  runAutonomousSelfRepair,
} from "../src/lib/selfRepairAgent";
import { checkActiveColabHealth, connectColabFromInput, disconnectColab } from "../src/lib/colabConnect";
import { settingsFixes } from "../src/lib/healthCheck";
import { toolDefs } from "../src/lib/tools";
import { store } from "../src/lib/store";

const REPO_ROOT = path.resolve(process.cwd());

describe("Google Colab CU Telemetry, Limity Użytkownika i Auto-Ochrona Budżetu", () => {
  const originalSettings = { ...store.settings, keys: { ...store.settings.keys } };

  beforeEach(() => {
    vi.restoreAllMocks();
    clearColabTelemetry();
    setColabBudgetConfig({
      totalPoolCu: 6000,
      sessionLimitCu: 50,
      dailyLimitCu: 120,
      monthlyLimitCu: 1200,
      autoDisconnectOnLimit: true,
      activeAccountLabel: "Konto 1",
    });
    store.setSettings({
      provider: "auto",
      model: "auto",
      modalUrl: "",
      keys: { ...originalSettings.keys, modal: "", groq: "gsk_test_backup_key" },
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await disconnectColab();
    clearColabTelemetry();
    store.setSettings({
      ...originalSettings,
      keys: { ...originalSettings.keys },
    });
  });

  it("oddziela lokalny budżet od salda konta i prognozuje tylko podaną stawkę aktywnego GPU", () => {
    const now = Date.now();
    recordColabHealthSample({
      endpoint: "https://l4-a.trycloudflare.com",
      gpu: "NVIDIA L4",
      vramGb: 22.5,
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      cuSpent: 12.5,
      cuRatePerHour: 5,
      cuLimit: 50,
      latencyMs: 240,
      now,
    });
    recordColabInferenceCall({
      endpoint: "https://l4-a.trycloudflare.com",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      tokensIn: 400,
      tokensOut: 220,
      latencyMs: 1100,
      now: now + 5000,
    });

    setColabBudgetConfig({ activeAccountLabel: "Konto 2" });
    recordColabHealthSample({
      endpoint: "https://a100-b.trycloudflare.com",
      gpu: "NVIDIA A100-SXM4-40GB",
      vramGb: 40,
      model: "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
      cuSpent: 25.0,
      cuRatePerHour: 8,
      cuLimit: 80,
      latencyMs: 190,
      now: now + 10_000,
    });

    const summary = getColabUsageSummary("https://a100-b.trycloudflare.com", now + 15_000);
    expect(summary.totalSessions).toBe(2);
    expect(summary.todayCu).toBe(37.5);
    expect(summary.allTimeCu).toBe(37.5);
    expect(summary.remainingPoolCu).toBe(5962.5);
    expect(summary.totalCalls).toBe(1);
    expect(summary.totalTokens).toBe(620);
    expect(summary.byGpu.length).toBe(2);
    expect(summary.byAccount.map((a) => a.key).sort()).toEqual(["Konto 1", "Konto 2"]);
    expect(summary.limits.exceeded).toBe(false);

    const l4Hours = summary.hoursRemaining.find((h) => h.gpu === "L4");
    const a100Hours = summary.hoursRemaining.find((h) => h.gpu === "A100 40GB");
    expect(summary.balanceSource).toBe("configured_budget");
    expect(l4Hours?.hours).toBeNull();
    expect(a100Hours?.hours).toBeCloseTo(745.3, 0);
    expect(estimateGpuRateCuPerHour("NVIDIA H100")).toBe(0);
  });

  it("automatycznie odłącza Google Colab, gdy sesja przekroczy ustawiony limit CU użytkownika", async () => {
    setColabBudgetConfig({ sessionLimitCu: 10, autoDisconnectOnLimit: true });

    let cuVal = 2.0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            cu_spent: cuVal,
            cu_limit: 50,
            expires_in_min: 55,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 503 });
    });

    const conn = await connectColabFromInput("jarvis-colab://guard.trycloudflare.com?token=tok_guard");
    expect(conn.ok).toBe(true);
    expect(store.settings.provider).toBe("modal");

    // Teraz zużycie przekracza limit sesji (10 CU) → checkActiveColabHealth ma sam odłączyć!
    cuVal = 11.2;
    const checked = await checkActiveColabHealth(2000);
    expect(checked.state).toBe("disconnected");
    expect(checked.error).toContain("limit sesji");
    expect(store.settings.provider).toBe("auto");
    expect(store.settings.modalUrl).toBe("");
  });

  it("settingsFixes() NIE resetuje niestandardowego modelu HuggingFace na podpiętym Google Colab GPU", () => {
    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: "https://l4-custom.trycloudflare.com/v1",
      keys: { ...store.settings.keys, modal: "tok_ok" },
    });
    const fixes = settingsFixes(store.settings);
    expect(fixes.some((f) => f.id === "model-mismatch")).toBe(false);
  });
});

describe("Autonomiczna Samonaprawa JARVIS, Profile 1-Klik, Narzędzia i Skrypt Ubuntu", () => {
  it("applyQuickSetupProfile ustawia 1 kliknięciem profile colab_ultra, android_apk i ubuntu_full", () => {
    const p1 = applyQuickSetupProfile("colab_ultra");
    expect(p1.ok).toBe(true);
    expect(getColabBudgetConfig().autoDisconnectOnLimit).toBe(true);

    const p2 = applyQuickSetupProfile("android_apk");
    expect(p2.ok).toBe(true);
    expect(store.settings.liveVoiceMode).toBe("fast");

    const p3 = applyQuickSetupProfile("ubuntu_full");
    expect(p3.ok).toBe(true);
    expect(store.settings.ollamaUrl).toContain("11434");
    expect(store.settings.liveVoiceUrl).toContain("3230");
  });

  it("runAutonomousSelfRepair wykonuje naprawę runtime + audyt platformy i rejestruje wszystkie 4 nowe narzędzia w tools.ts", async () => {
    const audit = await auditAndWakePlatform({ wakeServices: false });
    expect(audit.checks.length).toBeGreaterThanOrEqual(1);

    const rep = await runAutonomousSelfRepair({ level: "full" });
    expect(rep.steps.length).toBeGreaterThanOrEqual(3);
    expect(rep.platformAudit).toBeDefined();

    const names = new Set(toolDefs.map((t) => t.name));
    expect(names.has("colab_stats_and_limits")).toBe(true);
    expect(names.has("jarvis_self_repair")).toBe(true);
    expect(names.has("jarvis_quick_setup")).toBe(true);
    expect(names.has("ubuntu_apk_bridge")).toBe(true);
  });

  it("oba notebooki Colab wystawiają uwierzytelniony endpoint /api/limits oraz istnieje skrypt Ubuntu Doctor", () => {
    for (const nbFile of ["JARVIS_COLAB_LIVE_PHONE.ipynb", "JARVIS_LIVE_COLAB.ipynb"]) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, nbFile), "utf8");
      expect(raw).toContain('/api/limits');
      expect(raw).toContain('requests_count');
    }
    const doctorPath = path.join(REPO_ROOT, "scripts", "jarvis-ubuntu-doctor.sh");
    expect(fs.existsSync(doctorPath)).toBe(true);
    const scriptText = fs.readFileSync(doctorPath, "utf8");
    expect(scriptText).toContain("--apk-adb");
    expect(scriptText).toContain("adb reverse");
  });
});
