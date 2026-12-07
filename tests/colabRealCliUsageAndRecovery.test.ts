// @vitest-environment jsdom
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyColabCliUsageSnapshot,
  clearColabTelemetry,
  getColabBudgetConfig,
  getColabUsageSummary,
  parseColabCliUsageText,
  registerColabLowBalanceStopHandler,
  setActualColabBalance,
  setColabBudgetConfig,
  syncColabBalanceFromCli,
} from "../src/lib/colabTelemetry";
import {
  COLAB_GPU_RATES_CU_PER_HOUR,
  estimateGpuRateCuPerHour,
} from "../src/lib/colabTelemetry";
import {
  getLastWorkingColabConfig,
  recoverColabTunnelIfRuntimeAlive,
  rememberWorkingColabConfig,
  repairColabConnectionOneClick,
  resetColabAutoRuntimeCacheForTests,
  verifyColabRealResponse,
} from "../src/lib/colabAutoLauncher";
import { store } from "../src/lib/store";

const require = createRequire(import.meta.url);
const colabAutoCjs = require("../electron/colab-auto.cjs");

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeExecutableScript(dir: string, name: string, jsBody: string): string {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!${process.execPath}\n${jsBody}\n`, "utf8");
  fs.chmodSync(p, 0o755);
  return p;
}

describe("Google Colab — prawdziwe CLI `colab usage` (`execFile`), alarmy CU, auto-stop i tunnel recovery", () => {
  beforeEach(() => {
    localStorage.clear();
    clearColabTelemetry();
    resetColabAutoRuntimeCacheForTests();
    registerColabLowBalanceStopHandler(null);
    store.setSettings({
      provider: "modal",
      modalUrl: "",
      colabOAuthRefreshToken: "",
      colabOAuthAccessToken: "",
      colabActiveRuntimeName: "",
      colabActiveSessionName: "",
      keys: { ...store.settings.keys, modal: "" },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    registerColabLowBalanceStopHandler(null);
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
    while (tempDirs.length) {
      const d = tempDirs.pop();
      if (d) fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("[REAL RUNTIME execFile] uruchamia stub `colab usage` oraz `colab sessions`, zdejmuje ANSI i redaguje tokeny", async () => {
    const dir = makeTempDir("jarvis-colab-cli-");
    const stubBin = makeExecutableScript(
      dir,
      "colab-stub",
      `
const cmd = process.argv[2];
if (cmd === "usage") {
  process.stdout.write("\\x1b[32mCurrent balance: 842.5 compute units\\x1b[0m\\n");
  process.stdout.write("Usage rate: 4.8 CU/hr\\n");
  process.stdout.write("Active assignments: 1\\n");
  process.stdout.write("Debug Bearer secretAccessTokenValue123456 ya29.secretGoogleToken987654\\n");
  process.exit(0);
}
if (cmd === "sessions") {
  process.stdout.write("jarvis-live   L4   running\\n");
  process.exit(0);
}
process.exit(2);
`,
    );

    const usageRes = await colabAutoCjs.colabCliUsage({
      cliCommand: { cmd: stubBin, prefixArgs: [] },
      timeoutMs: 5000,
    });
    expect(usageRes.ok).toBe(true);
    expect(usageRes.installed).toBe(true);
    expect(usageRes.signedIn).toBe(true);
    expect(usageRes.status).toBe("REAL");
    expect(usageRes.balanceCu).toBe(842.5);
    expect(usageRes.burnRateCuPerHour).toBe(4.8);
    expect(usageRes.activeAssignments).toBe(1);
    expect(usageRes.error).toBe("");

    const sessionsRes = await colabAutoCjs.colabCliListSessions({
      cliCommand: { cmd: stubBin, prefixArgs: [] },
      timeoutMs: 5000,
    });
    expect(sessionsRes.ok).toBe(true);
    expect(sessionsRes.sessions).toHaveLength(1);
    expect(sessionsRes.sessions[0]).toMatchObject({ id: "jarvis-live", gpu: "L4", status: "running" });

    // Wyjście z tokenem i wygasłym logowaniem musi być zredagowane i oznaczone jako UNKNOWN + authExpired
    const authStub = makeExecutableScript(
      dir,
      "colab-expired",
      `
process.stderr.write("Error 401 unauthorized Bearer topSecretBearer123456 ya29.mySecretToken999 — run colab auth login\\n");
process.exit(1);
`,
    );
    const expiredRes = await colabAutoCjs.colabCliUsage({
      cliCommand: { cmd: authStub, prefixArgs: [] },
      timeoutMs: 5000,
    });
    expect(expiredRes.ok).toBe(false);
    expect(expiredRes.authExpired).toBe(true);
    expect(expiredRes.status).toBe("UNKNOWN");
    expect(expiredRes.balanceCu).toBeNull();
    expect(expiredRes.error).not.toContain("topSecretBearer123456");
    expect(expiredRes.error).not.toContain("mySecretToken999");

    // Obsługa JSON z `colab usage`
    const jsonParsed = parseColabCliUsageText(
      JSON.stringify({ balance: 120.75, usage_rate: 2.5, active_assignments: 2 }),
    );
    expect(jsonParsed.ok).toBe(true);
    expect(jsonParsed.balanceCu).toBe(120.75);
    expect(jsonParsed.burnRateCuPerHour).toBe(2.5);
    expect(jsonParsed.activeAssignments).toBe(2);
  });

  it("nie zmyśla stawek CU dla GPU, poprawnie rozróżnia cli_real / manual / unknown i wywołuje alarmy 25/15/10% + auto-stop", async () => {
    expect(Object.keys(COLAB_GPU_RATES_CU_PER_HOUR)).toHaveLength(0);
    expect(estimateGpuRateCuPerHour("A100 80GB")).toBe(0);
    expect(estimateGpuRateCuPerHour("L4")).toBe(0);

    // Brak CLI i brak ręcznej kalibracji (i budżet domyślny 0) => UNKNOWN
    setColabBudgetConfig({ totalPoolCu: 0 });
    const initial = getColabUsageSummary();
    expect(initial.balanceSource).toBe("unknown");
    expect(initial.remainingPoolCu).toBeNull();

    // Kalibracja ręczna => provenance = manual
    setActualColabBalance(200);
    expect(getColabUsageSummary().balanceSource).toBe("manual");
    expect(getColabUsageSummary().remainingPoolCu).toBe(200);

    // Wyczyść ręczną kalibrację przed świeżym cyklem alarmów z CLI (baza = 100 CU)
    clearColabTelemetry();

    // Prawdziwy odczyt CLI nadpisuje provenance => cli_real + oblicza realne godziny z burnRate
    const stopReasons: string[] = [];
    registerColabLowBalanceStopHandler((reason) => {
      stopReasons.push(reason);
    });
    setColabBudgetConfig({ autoStopAtPct: 15 });

    const s100 = applyColabCliUsageSnapshot({
      ok: true,
      installed: true,
      signedIn: true,
      balanceCu: 100,
      burnRateCuPerHour: 5,
      activeAssignments: 1,
    });
    expect(s100.balanceSource).toBe("cli_real");
    expect(s100.remainingPoolCu).toBe(100);
    expect(s100.realBurnRateCuPerHour).toBe(5);
    expect(s100.activeRuntimesCount).toBe(1);
    expect(s100.activeGpuHoursLeft).toBe(20);
    expect(s100.predictedExhaustionAt).not.toBeNull();
    expect(stopReasons).toHaveLength(0);

    // Spadek <= 25% -> alarm 25% (jeszcze bez auto-stop dla progu 15%)
    const s24 = applyColabCliUsageSnapshot({ ok: true, balanceCu: 24, burnRateCuPerHour: 4 });
    expect(s24.alarmThresholdTriggered).toBe(25);
    expect(stopReasons).toHaveLength(0);

    // Spadek <= 15% -> alarm 15% + wyzwolenie auto-stop handlera
    const s14 = applyColabCliUsageSnapshot({ ok: true, balanceCu: 14, burnRateCuPerHour: 4 });
    expect(s14.alarmThresholdTriggered).toBe(15);
    expect(stopReasons).toHaveLength(1);
    expect(stopReasons[0]).toContain("15%");

    // Spadek <= 10% -> alarm 10%
    const s9 = applyColabCliUsageSnapshot({ ok: true, balanceCu: 9, burnRateCuPerHour: 4 });
    expect(s9.alarmThresholdTriggered).toBe(10);

    // IPC Electron syncColabBalanceFromCli korzysta z jarvisDesktop.colabCliUsage
    (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
      platform: "linux",
      colabCliUsage: vi.fn(async () => ({
        ok: true,
        installed: true,
        signedIn: true,
        balanceCu: 777.5,
        burnRateCuPerHour: 3.1,
        activeAssignments: 1,
        syncedAt: Date.now(),
      })),
    };
    const synced = await syncColabBalanceFromCli();
    expect(synced.ok).toBe(true);
    expect(getColabBudgetConfig().cliBalanceCu).toBe(777.5);
    expect(synced.summary.balanceSource).toBe("cli_real");
  });

  it("[MOCKED API] weryfikuje rzeczywistą odpowiedź modelu (`verifyColabRealResponse`), pamięć ostatniego GPU oraz odzyskiwanie tunelu", async () => {
    // 1) Błąd HTTP 500 i 401 muszą zostać odrzucone
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })),
    );
    const badAuth = await verifyColabRealResponse("https://demo.trycloudflare.com", "tok-1", "Dolphin-24B", { strict: true });
    expect(badAuth.ok).toBe(false);
    expect(badAuth.verified).toBe(false);
    expect(badAuth.error).toContain("401");

    // 1b) 404/405 nigdy nie mogą być uznane za gotowość, nawet bez strict=true.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    const notFound = await verifyColabRealResponse("https://demo.trycloudflare.com", "tok-1", "Dolphin-24B");
    expect(notFound.ok).toBe(false);
    expect(notFound.verified).toBe(false);
    expect(notFound.error).toContain("404");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("method not allowed", { status: 405 })));
    const methodNotAllowed = await verifyColabRealResponse("https://demo.trycloudflare.com", "tok-1", "Dolphin-24B");
    expect(methodNotAllowed.ok).toBe(false);
    expect(methodNotAllowed.verified).toBe(false);
    expect(methodNotAllowed.error).toContain("405");

    // 2) Odpowiedź 200 z treścią -> verified: true
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "OK" } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const good = await verifyColabRealResponse("https://demo.trycloudflare.com", "tok-1", "Dolphin-24B", { strict: true });
    expect(good.ok).toBe(true);
    expect(good.verified).toBe(true);
    expect(good.sample).toBe("OK");

    rememberWorkingColabConfig({ gpu: "NVIDIA L4", model: "dphn/Dolphin-Mistral-24B-Venice-Edition", endpoint: "https://demo.trycloudflare.com" });
    expect(getLastWorkingColabConfig()).toMatchObject({
      gpu: "NVIDIA L4",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      endpoint: "https://demo.trycloudflare.com",
    });

    // 3) Odzyskanie tunelu z żywego runtime (`recoverColabTunnelIfRuntimeAlive`) + `repairColabConnectionOneClick`
    store.setSettings({
      colabOAuthAccessToken: "mock-access-token",
      colabQuotaProject: "proj-demo",
      colabActiveRuntimeName: "projects/p/locations/l/runtimes/r1",
      colabActiveSessionName: "projects/p/locations/l/runtimes/r1/sessions/s1",
    });

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("colaboratory.googleapis.com/mcp")) {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              structuredContent: {
                stdout: `JARVIS_POLL:{"ok":true,"state":{"status":"ready","url":"https://recovered-tunnel.trycloudflare.com","token":"recovered-tok-123","gpu":"NVIDIA L4","model":"dphn/Dolphin-Mistral-24B-Venice-Edition"}}`,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            status: "ok",
            gpu: "NVIDIA L4",
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            vram_gb: 24,
            vram_used_gb: 14,
            voice_tts: true,
            voice_asr: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/v1/chat/completions")) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "OK" } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const rec = await recoverColabTunnelIfRuntimeAlive();
    expect(rec.ok).toBe(true);
    expect(rec.recoveredTunnel).toBe(true);
    expect(rec.reusedRuntime).toBe(true);
    expect(rec.url).toContain("https://recovered-tunnel.trycloudflare.com");

    const rep = await repairColabConnectionOneClick({ verifyInference: true });
    expect(rep.ok).toBe(true);
    expect(rep.alreadyOnline).toBe(true);
    expect(rep.inferenceVerified).toBe(true);
  });
});
