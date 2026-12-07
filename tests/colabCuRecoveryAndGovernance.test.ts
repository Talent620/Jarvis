// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  calibrateColabGpuRateFromCliDelta,
  clearColabGpuRate,
  clearColabTelemetry,
  clearManualColabCalibration,
  evaluateColabStartGate,
  getColabBudgetConfig,
  getColabUsageSummary,
  normalizeColabGpuKey,
  resolveColabGpuRate,
  setActualColabBalance,
  setColabBudgetConfig,
  setColabCliWebBridge,
  setColabGpuRateManual,
  syncColabBalanceFromCli,
} from "../src/lib/colabTelemetry";
import {
  beginColabActiveTask,
  buildColabHeadlessBootstrapCode,
  getActiveColabTaskCount,
  stopActiveColabRuntime,
} from "../src/lib/colabAutoLauncher";
import { store } from "../src/lib/store";

const REPO_ROOT = path.resolve(process.cwd());
const origSettings = { ...store.settings };

function mockCliFetch(payload: Record<string, unknown>, ok = true) {
  const fn = vi.fn(async (url: string | URL) => {
    const s = String(url);
    if (s.includes("/api/colab/cli-usage")) {
      return new Response(JSON.stringify(payload), {
        status: ok ? 200 : 500,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("P0/P1 — Colab CU Recovery, Provenance Envelopes, GPU Rates, Start Gate & Notebook Guard", () => {
  beforeEach(() => {
    clearColabTelemetry();
    setColabCliWebBridge(null);
    store.setSettings({
      ...origSettings,
      modalUrl: "",
      colabToken: "",
      colabOAuthAccessToken: "",
      colabOAuthRefreshToken: "",
    });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    clearColabTelemetry();
    setColabCliWebBridge(null);
    store.setSettings({ ...origSettings });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rozdziela rzeczywiste saldo CLI, ręczną kalibrację, lokalny budżet ochronny i stawkę GPU CU/h bez mylenia źródeł", async () => {
    setColabBudgetConfig({ totalPoolCu: 100 });
    setActualColabBalance(48.39);

    const manualOnly = getColabUsageSummary(undefined, Date.now());
    expect(manualOnly.envelopes.realAccountBalance.value).toBeNull();
    expect(manualOnly.envelopes.realAccountBalance.provenance).toBe("unknown");
    expect(manualOnly.envelopes.manualBalance.value).toBeCloseTo(48.39, 2);
    expect(manualOnly.envelopes.localBudgetRemaining.value).toBeCloseTo(100, 1);
    expect(manualOnly.envelopes.localBudgetRemaining.provenance).toBe("configured_budget");
    expect(manualOnly.envelopes.activeGpuRate.value).toBeNull();
    expect(manualOnly.envelopes.activeGpuRate.provenance).toBe("unknown");

    // Synchronizacja CLI przez web bridge :3230 ustawia cli_real bez nadpisania przez lokalny budżet
    const tSync = 1_765_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(tSync);
    setColabCliWebBridge({ baseUrl: "http://127.0.0.1:3230", token: "tok_test_bridge" });
    mockCliFetch({
      ok: true,
      installed: true,
      authenticated: true,
      balanceCu: 48.39,
      balanceUnknown: false,
      activeAssignments: 1,
      fetchedAt: tSync,
    });

    const synced = await syncColabBalanceFromCli();
    expect(synced.ok).toBe(true);
    expect(synced.summary.envelopes.realAccountBalance.value).toBeCloseTo(48.39, 2);

    const freshSummary = getColabUsageSummary(undefined, tSync + 60_000);
    expect(freshSummary.balanceSource).toBe("cli_real");
    expect(freshSummary.balanceProvenanceLabel).toBe("Rzeczywiste (Google Colab CLI)");
    expect(freshSummary.envelopes.realAccountBalance.value).toBeCloseTo(48.39, 2);
    expect(freshSummary.envelopes.realAccountBalance.stale).toBe(false);
    expect(freshSummary.envelopes.realAccountBalance.ageMs).toBeGreaterThanOrEqual(60_000);

    // Wykrycie wygaśnięcia (> 6 h)
    const staleSummary = getColabUsageSummary(undefined, tSync + 7 * 3_600_000);
    expect(staleSummary.envelopes.realAccountBalance.stale).toBe(true);

    // Czyszczenie ręcznej kalibracji NIE może skasować rzeczywistego salda CLI
    clearManualColabCalibration();
    const afterManualClear = getColabUsageSummary(undefined, tSync + 120_000);
    expect(afterManualClear.envelopes.manualBalance.value).toBeNull();
    expect(afterManualClear.envelopes.realAccountBalance.value).toBeCloseTo(48.39, 2);
  });

  it("normalizuje nazwy GPU, izoluje stawki między T4 i L4 (zero kopiowania stawek) oraz kalibruje stawkę z delty CLI", () => {
    expect(normalizeColabGpuKey("Tesla T4")).toBe("T4");
    expect(normalizeColabGpuKey("NVIDIA L4")).toBe("L4");
    expect(normalizeColabGpuKey("NVIDIA A100-SXM4-40GB")).toBe("A100-40GB");
    expect(normalizeColabGpuKey("NVIDIA A100 80GB")).toBe("A100-80GB");

    setColabGpuRateManual("T4", 1.96, "Test T4");
    const t4 = resolveColabGpuRate("Tesla T4");
    const l4 = resolveColabGpuRate("NVIDIA L4");
    expect(t4.cuPerHour).toBeCloseTo(1.96, 2);
    expect(t4.source).toBe("manual");
    expect(l4.cuPerHour).toBe(0);
    expect(l4.source).toBe("unknown");

    clearColabGpuRate("T4");
    expect(resolveColabGpuRate("T4").cuPerHour).toBe(0);

    // Odmowa kalibracji przy >1 aktywnej sesji lub czasie < 10 min
    const multiSession = calibrateColabGpuRateFromCliDelta({
      prevBalanceCu: 50.0,
      nextBalanceCu: 49.0,
      prevAt: 0,
      nextAt: 30 * 60_000,
      gpuName: "Tesla T4",
      activeAssignments: 2,
      save: true,
    });
    expect(multiSession.calibrated).toBe(false);
    expect(multiSession.reason).toBe("REQUIRES_SINGLE_ACTIVE_RUNTIME");

    const tooShort = calibrateColabGpuRateFromCliDelta({
      prevBalanceCu: 50.0,
      nextBalanceCu: 49.5,
      prevAt: 0,
      nextAt: 5 * 60_000,
      gpuName: "Tesla T4",
      activeAssignments: 1,
      save: true,
    });
    expect(tooShort.calibrated).toBe(false);
    expect(tooShort.reason).toBe("INSUFFICIENT_DURATION_MIN");

    // Poprawna kalibracja z pojedynczej sesji GPU >= 10 min i delty >= 0.1 CU
    const calibrated = calibrateColabGpuRateFromCliDelta({
      prevBalanceCu: 50.0,
      nextBalanceCu: 48.04,
      prevAt: 0,
      nextAt: 60 * 60_000,
      gpuName: "Tesla T4",
      activeAssignments: 1,
      save: true,
    });
    expect(calibrated.calibrated).toBe(true);
    expect(calibrated.profile?.cuPerHour).toBeCloseTo(1.96, 2);
    const resolvedMeasured = resolveColabGpuRate("T4");
    expect(resolvedMeasured.cuPerHour).toBeCloseTo(1.96, 2);
    expect(resolvedMeasured.source).toBe("cli_calibrated");
  });

  it("egzekwuje Start Gate (pełna kontrola kosztu vs sesja testowa 15-120 min) oraz wstrzykuje env do bootstrapu i chroni aktywne zadania", async () => {
    setColabBudgetConfig({ sessionLimitCu: 8 });
    const blocked = evaluateColabStartGate({ gpuHint: "L4" });
    expect(blocked.allowed).toBe(false);
    expect(blocked.mode).toBe("blocked");

    const bounded = evaluateColabStartGate({
      gpuHint: "L4",
      boundedTestSession: true,
      boundedTestMaxMinutes: 999,
    });
    expect(bounded.allowed).toBe(true);
    expect(bounded.mode).toBe("bounded_test_session");
    expect(bounded.sessionMaxMin).toBe(120);

    setColabGpuRateManual("L4", 4.8, "Test L4");
    const full = evaluateColabStartGate({ gpuHint: "L4" });
    expect(full.allowed).toBe(true);
    expect(full.mode).toBe("full_cost_control");
    expect(full.cuPerHour).toBeCloseTo(4.8, 2);
    expect(getColabBudgetConfig().sessionLimitCu).toBe(8);

    const bootstrapBounded = buildColabHeadlessBootstrapCode({
      modelChoice: "AUTO",
      idleStopMinutes: 45,
      cuEstimatePerHour: 0,
      cuBudget: 10,
      boundedTestSession: true,
      sessionMaxMinutes: 45,
      costControlMode: "bounded_test_session",
    });
    expect(bootstrapBounded).toContain('\\"bounded_test_session\\":\\"1\\"');
    expect(bootstrapBounded).toContain('\\"session_max_min\\":45');
    expect(bootstrapBounded).toContain("env['JARVIS_BOUNDED_TEST_SESSION']");
    expect(bootstrapBounded).toContain("env['JARVIS_SESSION_MAX_MIN']");

    const bootstrapFull = buildColabHeadlessBootstrapCode({
      modelChoice: "AUTO",
      idleStopMinutes: 45,
      cuEstimatePerHour: 1.96,
      cuBudget: 8,
      boundedTestSession: false,
      costControlMode: "full_cost_control",
    });
    expect(bootstrapFull).toContain('\\"cu_estimate_per_hour\\":1.96');
    expect(bootstrapFull).toContain('\\"cu_budget\\":8');
    expect(bootstrapFull).toContain("env['JARVIS_CU_ESTIMATE_PER_HOUR']");
    expect(bootstrapFull).toContain("env['JARVIS_CU_BUDGET']");

    // Aktywne zadanie blokuje nie-wymuszone idle auto-stop
    expect(getActiveColabTaskCount()).toBe(0);
    const release = beginColabActiveTask("task_recovery_check");
    expect(getActiveColabTaskCount()).toBe(1);
    const stopBlocked = await stopActiveColabRuntime({ reason: "idle" });
    expect(stopBlocked.ok).toBe(false);
    expect(stopBlocked.deferred).toBe(true);
    expect(stopBlocked.message).toMatch(/aktywne/i);
    release();
    expect(getActiveColabTaskCount()).toBe(0);
  });

  it("uruchamia w Pythonie blok bezpiecznika CU z JARVIS_COLAB_LIVE_PHONE.ipynb w 3 trybach (domyślny RuntimeError, sesja testowa, jawna stawka CU/h)", () => {
    const nbPath = path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
    const pyDriver = `
import json, os, sys, textwrap, time

with open(sys.argv[1], "r", encoding="utf-8") as f:
    nb = json.load(f)
code_cells = [c for c in nb["cells"] if c.get("cell_type") == "code"]
src = "".join(code_cells[0]["source"])
lines = src.splitlines()

top_start = next(i for i, l in enumerate(lines) if "SESSION_MAX_MINUTES =" in l)
top_end = next(i for i, l in enumerate(lines) if "CU_SAFETY_MARGIN =" in l) + 1
guard_start = next(i for i, l in enumerate(lines) if "cu_per_hour = float(CU_ESTIMATE_PER_HOUR)" in l)
guard_end = next(i for i, l in enumerate(lines) if "session_deadline =" in l) + 1

# Odfiltruj ewentualne przypisania niezwiązane z CU w bloku top_start..top_end (zostaw importy/CU/SESSION env)
top_src = "\\n".join(
    ["import os, time"]
    + [l for l in lines[top_start:top_end] if not l.startswith("from ") and not l.startswith("import ")]
)
guard_src = textwrap.dedent("\\n".join(lines[guard_start:guard_end]))
combined = top_src + "\\n" + guard_src
env = {"os": os, "time": time}
exec(compile(combined, "notebook_cu_guard", "exec"), env, env)
cu_mode = "bounded_test_session" if env.get("bounded_test_mode") else "full_cost_control"
print(json.dumps({
    "cu_mode": cu_mode,
    "cu_rate": env.get("CU_ESTIMATE_PER_HOUR"),
    "max_cu_budget": env.get("MAX_CU_BUDGET"),
    "session_max_min": env.get("session_max_min"),
}))
`;

    // 1. Domyślny stan (0.0 + brak bounded test) -> MUSI rzucić RuntimeError
    let defaultFailed = false;
    let defaultStderr = "";
    try {
      execFileSync("python3", ["-c", pyDriver, nbPath], {
        env: { PATH: process.env.PATH || "/usr/bin:/bin" },
        encoding: "utf8",
      });
    } catch (err) {
      defaultFailed = true;
      defaultStderr = String((err as { stderr?: string }).stderr || err);
    }
    expect(defaultFailed).toBe(true);
    expect(defaultStderr).toContain("GPU Worker zatrzymany: CU_ESTIMATE_PER_HOUR nie jest ustawione");

    // 2. Bounded test session z limitem 45 min -> przechodzi bez zgadywania stawki CU/h
    const outBounded = JSON.parse(
      execFileSync("python3", ["-c", pyDriver, nbPath], {
        env: {
          PATH: process.env.PATH || "/usr/bin:/bin",
          JARVIS_BOUNDED_TEST_SESSION: "1",
          JARVIS_SESSION_MAX_MIN: "45",
        },
        encoding: "utf8",
      }).trim(),
    );
    expect(outBounded.cu_mode).toBe("bounded_test_session");
    expect(outBounded.session_max_min).toBe(45);

    // 3. Jawna stawka + budżet -> full_cost_control
    const outFull = JSON.parse(
      execFileSync("python3", ["-c", pyDriver, nbPath], {
        env: {
          PATH: process.env.PATH || "/usr/bin:/bin",
          JARVIS_CU_ESTIMATE_PER_HOUR: "1.96",
          JARVIS_CU_BUDGET: "8.0",
        },
        encoding: "utf8",
      }).trim(),
    );
    expect(outFull.cu_mode).toBe("full_cost_control");
    expect(outFull.cu_rate).toBeCloseTo(1.96, 2);
    expect(outFull.max_cu_budget).toBeCloseTo(8.0, 2);
  });
});
