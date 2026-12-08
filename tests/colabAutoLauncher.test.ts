import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { store } from "../src/lib/store";
import {
  clearColabTelemetry,
  setColabBudgetConfig,
  setColabGpuRateManual,
} from "../src/lib/colabTelemetry";
import {
  COLAB_AUTO_MODEL_CATALOG,
  COLAB_MCP_ENDPOINT,
  MODAL_GOOGLE_SYNC_URL,
  buildColabHeadlessBootstrapCode,
  buildColabOAuthAuthorizeUrl,
  buildCostAwareGpuCandidateSpecs,
  buildGpuCandidateSpecs,
  callColabMcpTool,
  discoverGoogleQuotaProject,
  importGoogleTokenJsonToSettings,
  makeUuidV4,
  maybeAutoStartColabInBackground,
  parseGoogleTokenJson,
  parseMcpHttpPayload,
  resetColabAutoRuntimeCacheForTests,
  resolveColabAccessToken,
  startAndConnectColabAuto,
  stopActiveColabRuntime,
  syncKeysFromGoogleAccount,
} from "../src/lib/colabAutoLauncher";
import { connectAnything, looksLikeConnectInput } from "../src/lib/autoSetup";
import { SENSITIVE_STRING_KEYS } from "../src/lib/secretsVault";

const REPO_ROOT = path.resolve(__dirname, "..");

function makeJsonResp(obj: unknown, status = 200, contentType = "application/json") {
  const body = typeof obj === "string" ? obj : JSON.stringify(obj);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => (k.toLowerCase() === "content-type" ? contentType : null) },
    text: async () => body,
    json: async () => (typeof obj === "string" ? JSON.parse(obj) : obj),
  } as unknown as Response;
}

function configureCostedColabTestRates(rates: Array<[string, number]>): void {
  clearColabTelemetry();
  setColabBudgetConfig({
    gpuRateProfiles: {},
    sessionLimitCu: 50,
    dailyLimitCu: 0,
    monthlyLimitCu: 0,
    allowBoundedTestSession: false,
  });
  for (const [gpu, rate] of rates) setColabGpuRateManual(gpu, rate, "trusted test fixture rate");
}

describe("Google Colab Auto-Launcher (official Colab MCP API + headless boot + Desktop bridge)", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetColabAutoRuntimeCacheForTests();
    store.setSettings({
      provider: "auto",
      model: "auto",
      modalUrl: "",
      keys: { ...store.settings.keys, modal: "" },
      colabAutoStart: false,
      colabPreferredGpu: "AUTO",
      colabPreferredModel: "AUTO (najmocniejszy dopasowany do GPU)",
      colabQuotaProject: "",
      colabOAuthClientId: "",
      colabOAuthClientSecret: "",
      colabOAuthRefreshToken: "",
      colabOAuthAccessToken: "",
      colabActiveRuntimeName: "",
      colabActiveSessionName: "",
      colabIdleStopMinutes: 45,
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    clearColabTelemetry();
    setColabBudgetConfig({ gpuRateProfiles: {}, allowBoundedTestSession: false });
  });

  it("parses Google token.json / ADC JSON, protects secrets in secretsVault and detects paste in chat", async () => {
    expect(SENSITIVE_STRING_KEYS).toContain("colabOAuthRefreshToken");
    expect(SENSITIVE_STRING_KEYS).toContain("colabOAuthAccessToken");
    expect(SENSITIVE_STRING_KEYS).toContain("colabOAuthClientSecret");

    const sampleJson = JSON.stringify({
      client_id: "12345-test.apps.googleusercontent.com",
      client_secret: "test-placeholder-secret",
      refresh_token: "1//0test-refresh-token-demo",
      quota_project_id: "jarvis-colab-demo",
    });

    expect(looksLikeConnectInput(sampleJson)).toBe(true);
    const parsed = parseGoogleTokenJson(sampleJson);
    expect(parsed.ok).toBe(true);
    expect(parsed.clientId).toBe("12345-test.apps.googleusercontent.com");
    expect(parsed.quotaProject).toBe("jarvis-colab-demo");

    const connRes = await connectAnything(sampleJson);
    expect(connRes.ok).toBe(true);
    expect(connRes.kind).toBe("colab");
    expect(store.settings.colabOAuthClientId).toBe("12345-test.apps.googleusercontent.com");
    expect(store.settings.colabOAuthRefreshToken).toBe("1//0test-refresh-token-demo");
    expect(store.settings.colabQuotaProject).toBe("jarvis-colab-demo");
    expect(store.settings.colabAutoStart).toBe(true);
  });

  it("builds valid Google OAuth authorize URL with colaboratory scope and UUID v4", () => {
    const u = buildColabOAuthAuthorizeUrl({
      clientId: "abc.apps.googleusercontent.com",
      redirectUri: "http://localhost:8085",
      state: "st123",
    });
    expect(u).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u).toContain("colaboratory");
    expect(u).toContain("access_type=offline");
    expect(u).toContain("prompt=consent");
    expect(makeUuidV4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("parses both plain JSON and SSE text/event-stream responses from colaboratory.googleapis.com/mcp", async () => {
    const sse = [
      "event: message",
      'data: {"jsonrpc":"2.0","id":1,"result":{"progress":50}}',
      "",
      "event: message",
      'data: {"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"subscriptionTier":"SUBSCRIPTION_TIER_PRO_PLUS"}}}',
    ].join("\n");
    const parsed = parseMcpHttpPayload(sse, "text/event-stream");
    expect((parsed.result as { structuredContent?: { subscriptionTier?: string } }).structuredContent?.subscriptionTier).toBe(
      "SUBSCRIPTION_TIER_PRO_PLUS",
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(COLAB_MCP_ENDPOINT);
      const hdrs = (init?.headers || {}) as Record<string, string>;
      expect(hdrs.Authorization).toBe("Bearer fake-access-token");
      expect(hdrs["x-goog-user-project"]).toBe("my-gcp-proj");
      return makeJsonResp(sse, 200, "text/event-stream");
    }) as typeof fetch;

    const out = await callColabMcpTool("get_subscription", {}, { accessToken: "fake-access-token", quotaProject: "my-gcp-proj" });
    expect(out.subscriptionTier).toBe("SUBSCRIPTION_TIER_PRO_PLUS");
  });

  it("builds smart GPU fallback chain (A100 -> L4 -> T4) honoring eligible specs", () => {
    const specs = [
      { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_HIGHMEM", eligible: true },
      { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_STANDARD", eligible: true },
      { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD", eligible: true },
      { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD", eligible: true },
      { variant: "VARIANT_GPU", accelerator: "H100", shape: "SHAPE_STANDARD", eligible: false },
    ];
    const forA100 = buildGpuCandidateSpecs("A100", specs);
    expect(forA100[0]).toEqual({ variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_HIGHMEM" });
    expect(forA100.map((s) => s.accelerator)).toEqual(["A100", "A100", "L4", "T4"]);
    expect(COLAB_AUTO_MODEL_CATALOG.length).toBeGreaterThanOrEqual(8);
  });

  it("AUTO ranks A100 -> L4 -> T4 and skips GPUs without an exact trusted CU rate", () => {
    clearColabTelemetry();
    setColabBudgetConfig({
      gpuRateProfiles: {},
      sessionLimitCu: 50,
      dailyLimitCu: 0,
      monthlyLimitCu: 0,
      allowBoundedTestSession: false,
    });
    try {
      setColabGpuRateManual("A100-40GB", 4, "test A100 rate");
      setColabGpuRateManual("L4", 4.8, "test L4 rate");
      const eligible = [
        { variant: "VARIANT_GPU", accelerator: "H100", shape: "SHAPE_STANDARD", eligible: true },
        { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_STANDARD", eligible: true },
        { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD", eligible: true },
        { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD", eligible: true },
      ];
      expect(buildGpuCandidateSpecs("AUTO", eligible).map((item) => item.accelerator)).toEqual(["A100", "L4", "T4"]);
      expect(buildGpuCandidateSpecs("H100", eligible).map((item) => item.accelerator)).toEqual(["H100", "A100", "L4", "T4"]);
      const selected = buildCostAwareGpuCandidateSpecs("AUTO", eligible);
      expect(selected.map((item) => item.accelerator)).toEqual(["A100", "L4"]);

      setColabBudgetConfig({
        gpuRateProfiles: {},
        sessionLimitCu: 50,
        allowBoundedTestSession: false,
      });
      setColabGpuRateManual("T4", 1.2, "test T4 rate");
      const fallback = buildCostAwareGpuCandidateSpecs("AUTO", eligible);
      expect(fallback.map((item) => item.accelerator)).toEqual(["T4"]);
    } finally {
      clearColabTelemetry();
      setColabBudgetConfig({ gpuRateProfiles: {}, allowBoundedTestSession: false });
    }
  });

  it("phone notebook documents AUTO allocation and reports the exact detected GPU tier", () => {
    const notebookPath = path.resolve(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
    const nb = JSON.parse(fs.readFileSync(notebookPath, "utf8")) as {
      metadata?: { colab?: { gpuType?: string } };
      cells?: Array<{ cell_type: string; source: string[] | string }>;
    };
    const source = (nb.cells || [])
      .map((cell) => Array.isArray(cell.source) ? cell.source.join("") : String(cell.source || ""))
      .join("\n");
    expect(nb.metadata?.colab?.gpuType).toBe("A100");
    expect(source).toContain('"gpu_profile": gpu_profile');
    expect(source).toContain('"gpu_tier": gpu_tier');
    expect(source).toContain('"gpu_count"');
    expect(source).toContain('"vram_free_gb"');
    expect(source).toContain('"driver_version"');
    expect(source).toContain('"cuda_available"');
    expect(source).not.toContain('"gpu_profile": "A100" if vram_gb >= 36.0 else "L4"');
    expect(source).toContain("Ścieżka AUTO");
  });

  it("does not invent GPU candidates when Colab returns no eligible runtime specs", () => {
    expect(buildGpuCandidateSpecs("AUTO", [])).toEqual([]);
  });

  it("runs full autonomous cold-start: create_runtime (with GPU fallback) -> create_session -> detached boot -> poll -> auto-connect -> stop", async () => {
    clearColabTelemetry();
    setColabBudgetConfig({
      gpuRateProfiles: {},
      sessionLimitCu: 50,
      dailyLimitCu: 0,
      monthlyLimitCu: 0,
      allowBoundedTestSession: false,
    });
    setColabGpuRateManual("A100-40GB", 4, "test A100 rate");
    setColabGpuRateManual("L4", 4.8, "test L4 rate");
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-demo.apps.googleusercontent.com",
        client_secret: "csec-demo",
        refresh_token: "1//demo-refresh",
        quota_project_id: "proj-demo",
      }),
    );

    const calls: string[] = [];
    let pollStep = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        calls.push("oauth_refresh");
        return makeJsonResp({ access_token: "ya29.fresh-demo-token", expires_in: 3600 });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}"));
        const tool = body.params?.name as string;
        const args = body.params?.arguments || {};
        calls.push(tool);

        if (tool === "get_subscription") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_PRO_PLUS" } } });
        }
        if (tool === "list_runtimes") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { runtimes: [] } } });
        }
        if (tool === "list_runtime_specs") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                runtimeSpecs: [
                  { key: { variant: "VARIANT_GPU", accelerator: "A100", shape: "SHAPE_STANDARD" }, eligible: true },
                  { key: { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD" }, eligible: true },
                ],
              },
            },
          });
        }
        if (tool === "create_runtime") {
          const acc = args.runtime?.runtimeSpec?.accelerator;
          if (acc === "A100") {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: { isError: true, content: [{ type: "text", text: "FAILED_PRECONDITION: A100 capacity exhausted" }] },
            });
          }
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-l4-auto-1", runtimeSpec: { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD" } } },
          });
        }
        if (tool === "create_session") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-l4-auto-1/sessions/jarvis-live" } },
          });
        }
        if (tool === "execute_code") {
          const code = String(args.code || "");
          if (code.includes("JARVIS_BOOT:")) {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: { structuredContent: { stdout: 'JARVIS_BOOT:{"started":true,"pid":4242}\n' } },
            });
          }
          pollStep++;
          if (pollStep === 1) {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: { structuredContent: { stdout: 'JARVIS_POLL:{"state":{"status":"opening_tunnel","gpu":"NVIDIA L4","model":"dphn/Dolphin-Mistral-24B-Venice-Edition"}}\n' } },
            });
          }
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                stdout:
                  'JARVIS_POLL:{"state":{"status":"ready","url":"https://auto-live.trycloudflare.com","token":"jcolab_autotoken_123456","pairing_code":"jarvis-colab://auto-live.trycloudflare.com?token=jcolab_autotoken_123456&model=dphn%2FDolphin-Mistral-24B-Venice-Edition","gpu":"NVIDIA L4","vram_gb":24,"model":"dphn/Dolphin-Mistral-24B-Venice-Edition"}}\n',
              },
            },
          });
        }
        if (tool === "delete_runtime") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: {} } });
        }
      }
      if (url === "https://auto-live.trycloudflare.com/health") {
        calls.push("colab_health");
        return makeJsonResp({
          ok: true,
          gpu: "NVIDIA L4",
          vram_gb: 24,
          model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
          uncensored: true,
          voice_tts: true,
          voice_asr: true,
        });
      }
      if (url === "https://auto-live.trycloudflare.com/v1/chat/completions") {
        calls.push("colab_inference");
        return makeJsonResp({ choices: [{ message: { content: "OK" } }] });
      }
      if (url === "https://auto-live.trycloudflare.com/jarvis/shutdown") {
        calls.push("colab_shutdown");
        return makeJsonResp({ ok: true });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const launchRes = await startAndConnectColabAuto({
      gpu: "A100",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      pollIntervalMs: 1000,
      maxWaitMs: 30_000,
    });

    expect(launchRes.ok).toBe(true);
    expect(launchRes.via).toBe("mcp");
    expect(launchRes.runtimeName).toBe("runtimes/r-l4-auto-1");
    expect(launchRes.gpu).toBe("NVIDIA L4");
    expect(store.settings.modalUrl).toBe("https://auto-live.trycloudflare.com/v1");
    expect(store.settings.keys.modal).toBe("jcolab_autotoken_123456");
    expect(store.settings.provider).toBe("modal");
    expect(calls).toContain("oauth_refresh");
    expect(calls).toContain("create_runtime");
    expect(calls).toContain("create_session");
    expect(calls).toContain("execute_code");
    expect(calls).toContain("colab_health");
    expect(calls).toContain("colab_inference");

    // 1-klik stop zwalnia runtime i zatrzymuje CU
    const stopRes = await stopActiveColabRuntime();
    expect(stopRes.ok).toBe(true);
    expect(calls).toContain("delete_runtime");
    expect(store.settings.colabActiveRuntimeName).toBe("");
  });

  it("does not run background auto-start when colabAutoStart is disabled", async () => {
    store.setSettings({ colabAutoStart: false });
    const res = await maybeAutoStartColabInBackground("app-open");
    expect(res).toBeNull();
  });

  it("validates Python syntax of detached bootstrap script, notebook headless hooks, and Electron bridge safety", () => {
    const bootCode = buildColabHeadlessBootstrapCode({ modelChoice: "dphn/Dolphin-Mistral-24B-Venice-Edition" });
    expect(bootCode).toContain("JARVIS_HEADLESS");
    expect(bootCode).toContain("start_new_session=True");
    expect(bootCode).toContain("JARVIS_BOOT:");

    const nbPath = path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
    const nb = JSON.parse(fs.readFileSync(nbPath, "utf8"));
    const cell1 = nb.cells[1].source.join("");
    expect(cell1).toContain("JARVIS_READY_FILE");
    expect(cell1).toContain("JARVIS_HEADLESS");
    expect(cell1).toContain("_write_jarvis_ready_file");

    // Sprawdź AST zarówno wygenerowanego bootstrapa jak i Cell 1 notebooka
    execFileSync("python3", ["-c", `import ast; ast.parse(${JSON.stringify(bootCode)}, 'boot.py')`], {
      encoding: "utf8",
    });
    execFileSync(
      "python3",
      ["-c", `import ast, json; nb=json.load(open(${JSON.stringify(nbPath)}, encoding='utf-8')); ast.parse(''.join(nb['cells'][1]['source']), 'cell1.py')`],
      { encoding: "utf8" },
    );

    // Sprawdź twardą allowlistę bezpieczeństwa w electron/colab-auto.cjs i zakres colaboratory w electron/google.cjs
    const cjsBridge = fs.readFileSync(path.join(REPO_ROOT, "electron/colab-auto.cjs"), "utf8");
    expect(cjsBridge).toContain("https://colaboratory.googleapis.com/mcp");
    expect(cjsBridge).toContain("ALLOWED_GPUS");
    expect(cjsBridge).toContain("SAFE_SESSION_RE");

    const googleCjs = fs.readFileSync(path.join(REPO_ROOT, "electron/google.cjs"), "utf8");
    expect(googleCjs).toContain("https://www.googleapis.com/auth/colaboratory");
    expect(googleCjs).toContain("connectColabOAuth");
  });

  it("heals mobile-mangled token.json pastes (wrapped newlines, smart quotes, fences, truncated braces) and exposes 1-tap file picker", () => {
    // 1. Zawijanie wierszy z terminala mobilnego + ogrodzenie markdown ```json
    const wrappedMobile = [
      "```json",
      "{",
      '  "client_id": "12345-demo-part1',
      'part2.apps.googleusercontent.com",',
      '  "client_secret": "dummy-sec',
      'ret-value",',
      '  "refresh_token": "1//0demo-wrapped',
      '-refresh-token-value",',
      '  "quota_project_id": "demo-proj-42",',
      "}",
      "```",
    ].join("\n");
    const r1 = parseGoogleTokenJson(wrappedMobile);
    expect(r1.ok).toBe(true);
    expect(r1.clientId).toBe("12345-demo-part1part2.apps.googleusercontent.com");
    expect(r1.clientSecret).toBe("dummy-secret-value");
    expect(r1.refreshToken).toBe("1//0demo-wrapped-refresh-token-value");
    expect(r1.quotaProject).toBe("demo-proj-42");

    // 2. Typograficzne cudzysłowy i brak zamykającego nawiasu }
    const smartQuotedTruncated =
      '„client_id”: “999-smart.apps.googleusercontent.com”, “client_secret”: “dummy-sec2”, “refresh_token”: “1//0smart-refresh-demo”';
    const r2 = parseGoogleTokenJson(smartQuotedTruncated);
    expect(r2.ok).toBe(true);
    expect(r2.clientId).toBe("999-smart.apps.googleusercontent.com");
    expect(r2.clientSecret).toBe("dummy-sec2");
    expect(r2.refreshToken).toBe("1//0smart-refresh-demo");

    // 3. Karta ColabAutoControlCard ma 1-klikowy wybór pliku token.json z fallbackiem FileReader (Chrome 79)
    const cardSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/ColabAutoControlCard.tsx"), "utf8");
    expect(cardSrc).toContain("Wybierz plik token.json");
    expect(cardSrc).toContain("handleTokenFilePick");
    expect(cardSrc).toContain("FileReader");
  });

  it("falls back from L4 to T4 when Colab MCP returns plain 'Precondition check failed.'", async () => {
    configureCostedColabTestRates([["L4", 4.8], ["T4", 1.2]]);
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-demo.apps.googleusercontent.com",
        client_secret: "csec-demo",
        refresh_token: "1//demo-refresh",
        quota_project_id: "proj-demo",
      }),
    );

    const attemptedGpus: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.fresh-demo-token", expires_in: 3600 });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}"));
        const tool = body.params?.name as string;
        const args = body.params?.arguments || {};
        if (tool === "get_subscription") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_NONE" } } });
        }
        if (tool === "list_runtimes") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { runtimes: [] } } });
        }
        if (tool === "list_runtime_specs") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                runtimeSpecs: [
                  { key: { variant: "VARIANT_GPU", accelerator: "L4", shape: "SHAPE_STANDARD" }, eligible: true },
                  { key: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" }, eligible: true },
                ],
              },
            },
          });
        }
        if (tool === "create_runtime") {
          const acc = String(args.runtime?.runtimeSpec?.accelerator || "");
          attemptedGpus.push(acc);
          if (acc === "L4") {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: { isError: true, content: [{ type: "text", text: "Precondition check failed." }] },
            });
          }
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-t4-fallback", runtimeSpec: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" } } },
          });
        }
        if (tool === "create_session") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-t4-fallback/sessions/jarvis-live" } },
          });
        }
        if (tool === "execute_code") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                stdout:
                  'JARVIS_BOOT:{"reused":true,"ready":{"status":"ready","url":"https://t4-fallback.trycloudflare.com","token":"jcolab_t4tok","gpu":"Tesla T4","model":"mlabonne/Qwen3-14B-abliterated"}}\n',
              },
            },
          });
        }
      }
      if (url === "https://t4-fallback.trycloudflare.com/health") {
        return makeJsonResp({ ok: true, gpu: "Tesla T4", vram_gb: 15, model: "mlabonne/Qwen3-14B-abliterated", uncensored: true });
      }
      if (url === "https://t4-fallback.trycloudflare.com/v1/chat/completions") {
        return makeJsonResp({ choices: [{ message: { content: "OK" } }] });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const res = await startAndConnectColabAuto({ gpu: "AUTO", pollIntervalMs: 1000, maxWaitMs: 30_000 });
    expect(res.ok).toBe(true);
    expect(attemptedGpus).toEqual(["L4", "T4"]);
    expect(res.gpu).toBe("Tesla T4");
  });

  it("never emits raise SystemExit or sys.exit in headless bootstrap script or Electron bridge (prevents Colab MCP executionError on reuse)", () => {
    const bootCode = buildColabHeadlessBootstrapCode({ modelChoice: "AUTO (najmocniejszy dopasowany do GPU)" });
    expect(bootCode).not.toMatch(/\braise\s+SystemExit\b|\bsys\.exit\b/);
    expect(bootCode).toContain("def _jarvis_colab_boot():");
    expect(bootCode).toContain("_pid_alive");

    const cjsBridge = fs.readFileSync(path.join(REPO_ROOT, "electron/colab-auto.cjs"), "utf8");
    expect(cjsBridge).not.toMatch(/\braise\s+SystemExit\b|\bsys\.exit\b/);
    expect(cjsBridge).toContain("def _jarvis_cli_boot():");
  });

  it("parses official Google Colab MCP executionError {name, value, traceback} instead of showing blank 'Error:'", async () => {
    configureCostedColabTestRates([["A100-40GB", 4]]);
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-err.apps.googleusercontent.com",
        client_secret: "csec-err",
        refresh_token: "1//err-refresh",
        quota_project_id: "proj-err",
      }),
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.err-token", expires_in: 3600 });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}"));
        const tool = body.params?.name as string;
        if (tool === "get_subscription") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_PRO" } } });
        }
        if (tool === "list_runtimes") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                runtimes: [{ name: "runtimes/r-a100-err", state: "STATE_ACTIVE", runtimeSpec: { accelerator: "A100" } }],
              },
            },
          });
        }
        if (tool === "create_session") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-a100-err/sessions/jarvis-live" } },
          });
        }
        if (tool === "execute_code") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                stdout: "",
                stderr: "",
                executionError: {
                  name: "RuntimeError",
                  value: "Nie udalo sie pobrac notebooka JARVIS z GitHub: URLError: timed out",
                  traceback: ["\u001b[0;31mRuntimeError\u001b[0m: Nie udalo sie pobrac notebooka"],
                },
              },
            },
          });
        }
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const res = await startAndConnectColabAuto({ gpu: "A100", pollIntervalMs: 1000, maxWaitMs: 15_000 });
    expect(res.ok).toBe(false);
    expect(res.message).toContain("RuntimeError: Nie udalo sie pobrac notebooka JARVIS z GitHub: URLError: timed out");
    expect(res.message).not.toMatch(/Błąd startu serwera na Colabie:\s*Error:\s*$/);
    expect(res.message).not.toContain("\u001b[");
  });

  it("tolerates legacy SystemExit: 0 when JARVIS_BOOT reuse tag is already present in stdout", async () => {
    configureCostedColabTestRates([["A100-40GB", 4]]);
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-sysexit.apps.googleusercontent.com",
        client_secret: "csec-sysexit",
        refresh_token: "1//sysexit-refresh",
        quota_project_id: "proj-sysexit",
      }),
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.sysexit-token", expires_in: 3600 });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}"));
        const tool = body.params?.name as string;
        if (tool === "get_subscription") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_PRO" } } });
        }
        if (tool === "list_runtimes") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                runtimes: [{ name: "runtimes/r-a100-reuse", state: "STATE_ACTIVE", runtimeSpec: { accelerator: "A100" } }],
              },
            },
          });
        }
        if (tool === "create_session") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-a100-reuse/sessions/jarvis-live" } },
          });
        }
        if (tool === "execute_code") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                stdout:
                  'JARVIS_BOOT:{"reused":true,"ready":{"status":"ready","url":"https://reuse-ok.trycloudflare.com","token":"jcolab_reusetok","gpu":"NVIDIA A100","model":"Qwen/Qwen3-32B"}}\n',
                executionError: { name: "SystemExit", value: "0", traceback: ["SystemExit: 0"] },
              },
            },
          });
        }
      }
      if (url === "https://reuse-ok.trycloudflare.com/health") {
        return makeJsonResp({ ok: true, gpu: "NVIDIA A100", vram_gb: 40, model: "Qwen/Qwen3-32B" });
      }
      if (url === "https://reuse-ok.trycloudflare.com/v1/chat/completions") {
        return makeJsonResp({ choices: [{ message: { content: "OK" } }] });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const res = await startAndConnectColabAuto({ gpu: "A100", pollIntervalMs: 1000, maxWaitMs: 15_000 });
    expect(res.ok).toBe(true);
    expect(res.gpu).toBe("NVIDIA A100");
    expect(store.settings.modalUrl).toBe("https://reuse-ok.trycloudflare.com/v1");
  });

  it("fails fast with log tail when Colab background server process exits before opening tunnel", async () => {
    configureCostedColabTestRates([["A100-40GB", 4]]);
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-dead.apps.googleusercontent.com",
        client_secret: "csec-dead",
        refresh_token: "1//dead-refresh",
        quota_project_id: "proj-dead",
      }),
    );

    let execCount = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.dead-token", expires_in: 3600 });
      }
      if (url === COLAB_MCP_ENDPOINT) {
        const body = JSON.parse(String(init?.body || "{}"));
        const tool = body.params?.name as string;
        if (tool === "get_subscription") {
          return makeJsonResp({ jsonrpc: "2.0", id: body.id, result: { structuredContent: { subscriptionTier: "SUBSCRIPTION_TIER_PRO" } } });
        }
        if (tool === "list_runtimes") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                runtimes: [{ name: "runtimes/r-a100-dead", state: "STATE_ACTIVE", runtimeSpec: { accelerator: "A100" } }],
              },
            },
          });
        }
        if (tool === "create_session") {
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: { structuredContent: { name: "runtimes/r-a100-dead/sessions/jarvis-live" } },
          });
        }
        if (tool === "execute_code") {
          execCount++;
          if (execCount === 1) {
            return makeJsonResp({
              jsonrpc: "2.0",
              id: body.id,
              result: { structuredContent: { stdout: 'JARVIS_BOOT:{"started":true,"pid":4242}\n' } },
            });
          }
          return makeJsonResp({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              structuredContent: {
                stdout:
                  'JARVIS_POLL:{"state":{"status":"booting","pid":4242},"alive":false,"tail":"Traceback...\\nModuleNotFoundError: No module named torch"}\n',
              },
            },
          });
        }
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const res = await startAndConnectColabAuto({ gpu: "A100", pollIntervalMs: 1000, maxWaitMs: 30_000 });
    expect(res.ok).toBe(false);
    expect(res.message).toContain("ModuleNotFoundError: No module named torch");
    expect(execCount).toBe(2);
  });

  it("auto-discovers Google Cloud quota project (quantum-flow-497601-p7) when token.json omits quota_project_id", async () => {
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-noquota.apps.googleusercontent.com",
        client_secret: "csec-noquota",
        refresh_token: "1//noquota-refresh",
      }),
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.noquota-token", expires_in: 3600 });
      }
      if (url.includes("cloudresourcemanager.googleapis.com/v1/projects")) {
        return makeJsonResp({
          projects: [
            { projectId: "gen-lang-client-0882511469", lifecycleState: "ACTIVE" },
            { projectId: "quantum-flow-497601-p7", lifecycleState: "ACTIVE" },
          ],
        });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;

    const auth = await resolveColabAccessToken();
    expect(auth.accessToken).toBe("ya29.noquota-token");
    expect(auth.quotaProject).toBe("quantum-flow-497601-p7");
    expect(store.settings.colabQuotaProject).toBe("quantum-flow-497601-p7");

    const direct = await discoverGoogleQuotaProject("ya29.noquota-token");
    expect(direct).toBe("quantum-flow-497601-p7");
  });

  it("syncs Modal 72B URL, Modal Voice, verified Gemini keys, and quotaProject via Google login (plus direct apikeys fallback)", async () => {
    store.setSettings({
      keys: { ...store.settings.keys, modal: "", gemini: "" },
      modalUrl: "",
      modalVoiceUrl: "",
      studioKeys: "",
      colabQuotaProject: "",
    });
    importGoogleTokenJsonToSettings(
      JSON.stringify({
        client_id: "cid-sync.apps.googleusercontent.com",
        client_secret: "csec-sync",
        refresh_token: "1//sync-refresh",
      }),
    );

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) {
        return makeJsonResp({ access_token: "ya29.sync-token", expires_in: 3600 });
      }
      if (url.includes("cloudresourcemanager.googleapis.com/v1/projects")) {
        return makeJsonResp({
          projects: [
            { projectId: "gen-lang-client-0882511469", lifecycleState: "ACTIVE" },
            { projectId: "quantum-flow-497601-p7", lifecycleState: "ACTIVE" },
          ],
        });
      }
      if (url === MODAL_GOOGLE_SYNC_URL) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        expect(hdrs.Authorization).toBe("Bearer ya29.sync-token");
        return makeJsonResp({
          ok: true,
          quotaProject: "quantum-flow-497601-p7",
          modalUrl: "https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1",
          modalVoiceUrl: "https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run",
          modalModel: "Qwen/Qwen2.5-72B-Instruct-AWQ",
          keys: {
            modal: "jvllm_demo_sync_token_001",
            gemini: "dummy-gem-key-001\ndummy-gem-key-002",
          },
        });
      }
      return makeJsonResp({ ok: false }, 404);
    }) as typeof fetch;
    globalThis.fetch = mockFetch;

    const outcome = await syncKeysFromGoogleAccount({ activateModal: true, fetchImpl: mockFetch, force: true });
    expect(outcome.ok).toBe(true);
    expect(outcome.modalConfigured).toBe(true);
    expect(outcome.geminiCount).toBe(2);
    expect(outcome.quotaProject).toBe("quantum-flow-497601-p7");
    expect(store.settings.modalUrl).toBe("https://ajozefczak59--jarvis-brain-serve.us-east.modal.run/v1");
    expect(store.settings.modalVoiceUrl).toBe("https://ajozefczak59--jarvis-voice-voiceservice-web.us-east.modal.run");
    expect(store.settings.keys.modal).toBe("jvllm_demo_sync_token_001");
    expect(store.settings.keys.gemini).toContain("dummy-gem-key-001");
    expect(store.settings.studioKeys).toContain("dummy-gem-key-002");
    expect(store.settings.provider).toBe("modal");
    expect(store.settings.model).toBe("Qwen/Qwen2.5-72B-Instruct-AWQ");
    expect(store.settings.colabQuotaProject).toBe("quantum-flow-497601-p7");
  });
});
