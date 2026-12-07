// @vitest-environment jsdom
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpOptions, HttpResponse } from "@capacitor/core";

const mockCapacitorRequest = vi.fn<(...args: [HttpOptions]) => Promise<HttpResponse>>();

vi.mock("@capacitor/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@capacitor/core")>();
  return {
    ...actual,
    Capacitor: {
      ...actual.Capacitor,
      isNativePlatform: () => true,
      getPlatform: () => "android",
    },
    CapacitorHttp: {
      ...actual.CapacitorHttp,
      request: (opts: HttpOptions) => mockCapacitorRequest(opts),
    },
  };
});

import capacitorConfig from "../capacitor.config";
import { createLiveVoiceServer } from "../live-voice/server.mjs";
import {
  clearHostBridgeEndpoints,
  resetHostBridgeForTests,
  saveHostBridgeEndpoints,
  setStandaloneMobileModeForTests,
} from "../src/lib/hostBridgeResolver";
import {
  offloadHeavyBatchToKaggle,
  runAutonomousSelfDiagnostics,
  startAutonomousSupervisor,
  stopAutonomousSupervisor,
} from "../src/lib/autonomousSupervisor";
import { resetGlobalCostLedgerForTests } from "../src/lib/globalCostLedger";
import {
  getIntelligenceMeshSnapshot,
  resetIntelligenceMeshForTests,
  routeWorkloadToMeshProvider,
} from "../src/lib/intelligenceMesh";
import {
  buildKaggleBatchScript,
  checkKaggleAvailability,
  clearStoredKaggleCredentials,
  collectKaggleJobArtifacts,
  configureKaggleCredentials,
  getActiveKaggleTransportBadge,
  getKaggleQueueSummary,
  KAGGLE_BATCH_TEMPLATES,
  KAGGLE_CAPABILITIES,
  pollKaggleJob,
  rejectLiveWorkloadOnKaggle,
  resetKaggleProviderForTests,
  setKaggleLiveBridge,
  submitKaggleJob,
  syncKaggleCredentialsFromPairedHost,
} from "../src/lib/kaggleProvider";
import { parseKaggleCredentialInput, setKaggleHttpTransportForTests } from "../src/lib/kaggleRestClient";
import { checkGithubApkUpdate } from "../src/lib/githubReleaseUpdater";
import { requestSeamlessProviderSwitch, resetSessionCoordinatorForTests } from "../src/lib/sessionCoordinator";
import { store } from "../src/lib/store";

const require = createRequire(import.meta.url);
const kaggleBridge = require("../electron/kaggle-bridge.cjs") as {
  redactSecrets: (text: string) => string;
  kaggleStatus: (opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kagglePushJob: (jobSpec: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleGetJobStatus: (slug: string, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleDownloadOutput: (slug: string, destDir: string, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleSaveCredentials: (payload: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleClearCredentials: (opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleExportCredentialsForSync: (opts?: Record<string, unknown>) => Record<string, unknown>;
};

describe("v5.2.0 — Universal Kaggle T4×2 Engine (Android APK Standalone CapacitorHttp + Ubuntu Zero-CLI + Mesh 4.0)", () => {
  let tmpRoot = "";

  beforeEach(() => {
    try { localStorage.clear(); } catch { /* ignore */ }
    mockCapacitorRequest.mockReset();
    setKaggleHttpTransportForTests(null);
    resetHostBridgeForTests();
    clearHostBridgeEndpoints();
    resetKaggleProviderForTests();
    resetGlobalCostLedgerForTests();
    resetIntelligenceMeshForTests();
    resetSessionCoordinatorForTests();
    store.setSettings({ kaggleApiToken: "", kaggleUsername: "", kaggleAuthMode: "auto" });
    setStandaloneMobileModeForTests(true);
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-kaggle-univ-"));
  });

  afterEach(async () => {
    await stopAutonomousSupervisor().catch(() => {});
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setKaggleHttpTransportForTests(null);
    resetHostBridgeForTests();
    resetKaggleProviderForTests();
    resetGlobalCostLedgerForTests();
    resetIntelligenceMeshForTests();
    resetSessionCoordinatorForTests();
    setStandaloneMobileModeForTests(null);
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("gwarantuje wyłączony globalny patch CapacitorHttp (zachowuje ReadableStream/SSE) i obsługuje oba formaty kluczy + guard KGAT w kaggle.json", () => {
    expect(capacitorConfig.plugins?.CapacitorHttp?.enabled).toBe(false);

    // 1) Token KGAT_...
    const fakeToken = "KGAT_alpha_secret_token_9876543210"; // secret-scan-allow
    const p1 = parseKaggleCredentialInput(`KAGGLE_API_TOKEN=${fakeToken}`);
    expect(p1.ok).toBe(true);
    expect(p1.authMethod).toBe("access_token");
    expect(p1.authHeader).toBe(`Bearer ${fakeToken}`);

    // 2) Klasyczny kaggle.json
    const p2 = parseKaggleCredentialInput('{"username":"artur_k","key":"legacy_secret_abcdef123456"}');
    expect(p2.ok).toBe(true);
    expect(p2.authMethod).toBe("kaggle_json");
    expect(p2.username).toBe("artur_k");
    expect(p2.authHeader.startsWith("Basic ")).toBe(true);

    // 3) KGAT_ omyłkowo wpisany w pole key JSON -> automatycznie Bearer + zachowany username!
    const p3 = parseKaggleCredentialInput(JSON.stringify({ username: "artur_smart", key: fakeToken }));
    expect(p3.ok).toBe(true);
    expect(p3.authMethod).toBe("access_token");
    expect(p3.username).toBe("artur_smart");
    expect(p3.authHeader).toBe(`Bearer ${fakeToken}`);
  });

  it("Android APK Standalone (bez Electron i :3230): realizuje pełny cykl KGAT_ + kaggle.json + www.kaggle.com + auto-detekcję/fallback username + diagnostykę SMS + redakcję", async () => {
    expect((window as unknown as { electronAPI?: unknown }).electronAPI).toBeUndefined();
    const calls: HttpOptions[] = [];
    const fakeToken = "KGAT_mobile_standalone_998877665544"; // secret-scan-allow
    const fakeLegacyKey = "legacy_key_secret_abc123456789";

    mockCapacitorRequest.mockImplementation(async (opts: HttpOptions) => {
      calls.push(opts);
      const u = opts.url;
      if (u.startsWith("https://www.kaggle.com/api/v1/kernels/list")) {
        const auth = String(opts.headers?.Authorization || "");
        if (auth === `Bearer ${fakeToken}`) {
          return {
            status: 200,
            url: u,
            headers: { "content-type": "application/json" },
            data: [{ ref: "artur_mobile/init-notebook", title: "Init" }],
          };
        }
        return {
          status: 200,
          url: u,
          headers: { "content-type": "application/json" },
          data: [],
        };
      }
      if (u.startsWith("https://www.kaggle.com/api/v1/oauth2/introspect")) {
        return {
          status: 200,
          url: u,
          headers: {},
          data: { active: false },
        };
      }
      if (u === "https://www.kaggle.com/api/v1/kernels/push") {
        const body = (opts.data || {}) as Record<string, unknown>;
        if (String(body.newTitle || "").includes("SMS_BLOCK")) {
          return {
            status: 403,
            url: u,
            headers: {},
            data: { message: `Phone verification required before using GPU with token ${fakeToken}` },
          };
        }
        return {
          status: 200,
          url: u,
          headers: { "content-type": "application/json" },
          data: {
            ref: body.slug,
            url: `https://www.kaggle.com/code/${String(body.slug)}`,
            versionNumber: 1,
            hasError: false,
          },
        };
      }
      if (u.startsWith("https://www.kaggle.com/api/v1/kernels/status")) {
        return {
          status: 200,
          url: u,
          headers: {},
          data: { status: "complete", failureMessage: "" },
        };
      }
      if (u.startsWith("https://www.kaggle.com/api/v1/kernels/output")) {
        return {
          status: 200,
          url: u,
          headers: {},
          data: {
            files: [
              { fileName: "jarvis_checkpoint.json", url: "https://storage.googleapis.com/kaggle-out/jarvis_checkpoint.json" },
              { fileName: "jarvis_result.json", url: "https://storage.googleapis.com/kaggle-out/jarvis_result.json" },
            ],
            log: `Run finished clean with token ${fakeToken}`,
          },
        };
      }
      if (u.endsWith("/jarvis_checkpoint.json")) {
        return { status: 200, url: u, headers: {}, data: { step: "complete", gpu_count: 2 } };
      }
      if (u.endsWith("/jarvis_result.json")) {
        return { status: 200, url: u, headers: {}, data: { ok: true, gpu: "Tesla T4, 15360 MiB\nTesla T4, 15360 MiB" } };
      }
      return { status: 404, url: u, headers: {}, data: { message: "NotFound" } };
    });

    // 1) Konfiguracja 1-klik tokenem KGAT_ -> auto-detekcja username z kernels/list
    const cfgRes = await configureKaggleCredentials(fakeToken);
    expect(cfgRes.ok).toBe(true);
    expect(cfgRes.status.via).toBe("direct_api");
    expect(cfgRes.status.backend).toBe("capacitor_http");
    expect(cfgRes.status.username).toBe("artur_mobile");
    expect(getActiveKaggleTransportBadge().mode).toBe("mobile_direct");
    expect(calls[0]?.url).toBe("https://www.kaggle.com/api/v1/kernels/list?mine=true&pageSize=5");
    expect(calls[0]?.headers?.Authorization).toBe(`Bearer ${fakeToken}`);

    // 2) Wysłanie zadania GPU T4x2 -> odpytanie statusu -> pobranie artefaktów & checkpoint JSON
    const sub = await submitKaggleJob({
      title: "Mobile Batch T4x2",
      taskKind: "batch_inference",
      code: buildKaggleBatchScript({ taskKind: "batch_inference", title: "Mobile Batch T4x2", templateId: "llm_batch_eval" }),
      enableGpu: true,
      enableInternet: true,
    });
    expect(sub.ok).toBe(true);
    expect(sub.job?.kernelSlug).toBe("artur_mobile/mobile-batch-t4x2");

    const pushCall = calls.find((c) => c.url === "https://www.kaggle.com/api/v1/kernels/push")!;
    expect(pushCall.data).toMatchObject({
      slug: "artur_mobile/mobile-batch-t4x2",
      language: "python",
      kernelType: "script",
      isPrivate: true,
      enableGpu: true,
      enableInternet: true,
      machineShape: "NvidiaTeslaT4",
    });

    const polled = await pollKaggleJob(sub.job!.id);
    expect(polled.ok).toBe(true);
    expect(polled.job?.status).toBe("complete");

    const artifacts = await collectKaggleJobArtifacts(sub.job!.id);
    expect(artifacts.ok).toBe(true);
    expect(artifacts.files).toEqual(["jarvis_checkpoint.json", "jarvis_result.json"]);
    expect(artifacts.checkpoint).toMatchObject({ step: "complete", gpu_count: 2 });
    expect(artifacts.result).toMatchObject({ ok: true });
    // Redakcja tokenu w logach
    expect(artifacts.log).not.toContain(fakeToken);
    expect(artifacts.log).toContain("[REDACTED:KAGGLE_TOKEN]");

    // 3) Diagnostyka braku weryfikacji SMS po polsku + brak wycieku sekretu
    const smsRes = await submitKaggleJob({ title: "SMS_BLOCK Test", taskKind: "model_benchmark", enableGpu: true });
    expect(smsRes.ok).toBe(false);
    expect(smsRes.phoneVerificationRequired).toBe(true);
    expect(smsRes.error).toMatch(/weryfikacji numeru telefonu \(SMS\)/i);
    expect(smsRes.error).not.toContain(fakeToken);
    expect(runAutonomousSelfDiagnostics().issues.some((i) => /SMS/i.test(i))).toBe(true);

    // 4) Klasyczny kaggle.json z Basic auth oraz tryb Fallback (gdy mostek LAN offline)
    await clearStoredKaggleCredentials();
    saveHostBridgeEndpoints({ lanUrl: "http://192.168.1.99:3230", token: "bridge-tok" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("ECONNREFUSED offline host");
      }) as unknown as typeof fetch,
    );
    const jsonCfg = await configureKaggleCredentials(
      JSON.stringify({ username: "artur_legacy", key: fakeLegacyKey }),
      { syncToHostBridge: true },
    );
    expect(jsonCfg.ok).toBe(true);
    expect(jsonCfg.status.authMethod).toBe("kaggle_json");
    expect(jsonCfg.status.via).toBe("direct_api");
    expect(jsonCfg.status.username).toBe("artur_legacy");
    const lastListCall = calls.filter((c) => c.url.includes("/kernels/list")).pop()!;
    expect(String(lastListCall.headers?.Authorization || "")).toMatch(/^Basic /);
    expect(String(lastListCall.headers?.Authorization || "")).not.toContain(fakeLegacyKey);

    // 5) Świeże konto bez notebooków (puste kernels/list) + checkKaggleAvailability + fallback username z UI
    await clearStoredKaggleCredentials();
    clearHostBridgeEndpoints();
    const freshToken = "KGAT_fresh_empty_account_token_98765"; // secret-scan-allow
    store.setSettings({ kaggleApiToken: freshToken, kaggleUsername: "" });
    const freshAvail = await checkKaggleAvailability();
    expect(freshAvail.authenticated).toBe(true);
    expect(freshAvail.needsUsernameHint).toBe(true);
    const subNoUser = await submitKaggleJob({ title: "Missing User", taskKind: "model_benchmark", enableGpu: true });
    expect(subNoUser.ok).toBe(false);
    expect(subNoUser.error).toMatch(/username/i);

    const subExplicitUser = await submitKaggleJob({
      title: "Explicit User Job",
      taskKind: "model_benchmark",
      username: "artur_new_acc",
      enableGpu: true,
    });
    expect(subExplicitUser.ok).toBe(true);
    expect(subExplicitUser.job?.kernelSlug).toBe("artur_new_acc/explicit-user-job");
  });

  it("Ubuntu Zero-CLI: automatyczny fallback Node.js HTTPS przy braku binarki `kaggle` (ENOENT), bezpieczny zapis 0600 i autoryzowany sync PC->APK", async () => {
    const tmpHome = path.join(tmpRoot, "home");
    const fakeToken = "KGAT_ubuntu_zero_cli_secret_123456"; // secret-scan-allow
    const outDir = path.join(tmpRoot, "dl-out");

    // Lokalny mock serwera Kaggle API v1 do testu klienta Node.js HTTPS w kaggle-bridge.cjs
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url || "/", "http://127.0.0.1");
      if (u.pathname === "/api/v1/kernels/list") {
        expect(req.headers.authorization).toBe(`Bearer ${fakeToken}`);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([{ ref: "ubuntu_k53/first-kernel" }]));
        return;
      }
      if (u.pathname === "/api/v1/kernels/push") {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          const body = JSON.parse(raw || "{}");
          expect(body.machineShape).toBe("NvidiaTeslaT4");
          expect(body.enableGpu).toBe(true);
          expect(body.enableInternet).toBe(true);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ref: body.slug, url: `https://www.kaggle.com/code/${body.slug}`, hasError: false }));
        });
        return;
      }
      if (u.pathname === "/api/v1/kernels/status") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "complete" }));
        return;
      }
      if (u.pathname === "/api/v1/kernels/output") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            files: [
              { fileName: "../../etc/evil_escape_jarvis_result.json", url: "/api/v1/blob/jarvis_result.json" },
              { fileName: "jarvis_checkpoint.json", url: "/api/v1/blob/jarvis_checkpoint.json" },
            ],
            log: `Zero-CLI complete ${fakeToken}`,
          }),
        );
        return;
      }
      if (u.pathname === "/api/v1/blob/jarvis_result.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, mode: "zero-cli" }));
        return;
      }
      if (u.pathname === "/api/v1/blob/jarvis_checkpoint.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ step: "complete" }));
        return;
      }
      res.writeHead(404);
      res.end("{}");
    });

    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const addr = srv.address() as { port: number };
    const mockApiBase = `http://127.0.0.1:${addr.port}/api/v1`;

    const bridgeOpts = {
      homeDir: tmpHome,
      env: { ...process.env, HOME: tmpHome, KAGGLE_API_TOKEN: "", KAGGLE_USERNAME: "", KAGGLE_KEY: "" },
      binOverride: path.join(tmpRoot, "missing-kaggle-cli"),
      strictBinOverride: true,
      apiBaseUrl: mockApiBase,
    };

    try {
      // 1) Zapis poświadczeń z kontrolą chmod 0700 / 0600 oraz Zero-CLI weryfikacja statusu
      const saved = await kaggleBridge.kaggleSaveCredentials({ rawInput: fakeToken }, bridgeOpts);
      expect(saved.ok).toBe(true);
      expect(saved.backend).toBe("https_direct");
      expect(saved.authenticated).toBe(true);
      expect(saved.username).toBe("ubuntu_k53");

      const dirMode = fs.statSync(path.join(tmpHome, ".kaggle")).mode & 0o777;
      const fileMode = fs.statSync(path.join(tmpHome, ".kaggle", "access_token")).mode & 0o777;
      expect(dirMode & 0o077).toBe(0);
      expect(fileMode).toBe(0o600);

      // 2) Push -> Status -> Output przez Node.js HTTPS (bez pythona/CLI) + obrona przed path traversal!
      const pushed = await kaggleBridge.kagglePushJob(
        { id: "ubuntu_k53/zero-cli-eval", title: "Zero CLI Eval", code: "print('hi')", enableGpu: true },
        bridgeOpts,
      );
      expect(pushed.ok).toBe(true);
      expect(pushed.backend).toBe("https_direct");

      const status = await kaggleBridge.kaggleGetJobStatus("ubuntu_k53/zero-cli-eval", bridgeOpts);
      expect(status.ok).toBe(true);
      expect(status.status).toBe("complete");

      const dl = await kaggleBridge.kaggleDownloadOutput("ubuntu_k53/zero-cli-eval", outDir, {
        ...bridgeOpts,
        allowedRoot: tmpRoot,
        allowCustomDest: true,
      });
      expect(dl.ok).toBe(true);
      expect(dl.backend).toBe("https_direct");
      expect((dl.files as string[]).every((f) => path.resolve(f).startsWith(path.resolve(outDir)))).toBe(true);
      expect(dl.checkpoint).toMatchObject({ step: "complete" });
      expect(dl.log).not.toContain(fakeToken);

      // 3) Autoryzowana synchronizacja PC (:3230) -> Telefon APK
      const liveSrv = createLiveVoiceServer({
        port: 0,
        warmup: false,
        allowLan: true,
        dbPath: path.join(tmpRoot, "sync.db"),
        runtimeDir: path.join(tmpRoot, "rt-sync"),
        resolveRemoteAddress: () => "192.168.1.44",
        kaggleCliBridge: {
          kaggleStatus: () => kaggleBridge.kaggleStatus(bridgeOpts),
          kaggleSaveCredentials: (p: Record<string, unknown>) => kaggleBridge.kaggleSaveCredentials(p, bridgeOpts),
          kaggleClearCredentials: () => kaggleBridge.kaggleClearCredentials(bridgeOpts),
          kaggleExportCredentialsForSync: () => kaggleBridge.kaggleExportCredentialsForSync(bridgeOpts),
        },
      });
      const info = await liveSrv.start();
      try {
        // Bezpośredni test HTTP na serwerze :3230
        const badSync = await fetch(`${info.url}/api/kaggle/export-for-mobile`, {
          method: "POST",
          headers: { Authorization: `Bearer ${info.token}` },
        });
        expect(badSync.status).toBe(400);

        setStandaloneMobileModeForTests(false);
        setKaggleLiveBridge({ baseUrl: info.url, token: info.token });
        store.setSettings({ kaggleApiToken: "", kaggleUsername: "" });
        const synced = await syncKaggleCredentialsFromPairedHost();
        expect(synced.ok).toBe(true);
        expect(synced.status?.username).toBe("ubuntu_k53");
        expect(store.settings.kaggleApiToken).toBe(fakeToken);
      } finally {
        setKaggleLiveBridge(null);
        await liveSrv.close();
      }
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it("IntelligenceMesh + AutonomousSupervisor kierują wsad na Kaggle ($0) z twardym odrzuceniem Live, a OTA wykrywa 5.2.0 > 5.1.0", async () => {
    const fakeToken = "KGAT_mesh_integration_secret_123456"; // secret-scan-allow
    mockCapacitorRequest.mockImplementation(async (opts: HttpOptions) => {
      if (opts.url.includes("/kernels/list")) {
        return { status: 200, url: opts.url, headers: {}, data: [{ ref: "artur_mesh/worker" }] };
      }
      if (opts.url.includes("/kernels/push")) {
        return { status: 200, url: opts.url, headers: {}, data: { ref: "artur_mesh/rag-build", hasError: false } };
      }
      return { status: 200, url: opts.url, headers: {}, data: {} };
    });

    await configureKaggleCredentials(fakeToken);
    const snap = getIntelligenceMeshSnapshot();
    const kaggleDesc = snap.providers.find((p) => p.id === "kaggle")!;
    expect(kaggleDesc.status).toBe("READY");
    expect(kaggleDesc.capabilities.liveVoice).toBe(false);
    expect(kaggleDesc.costCategory).toBe("kaggle_free_quota");

    expect(KAGGLE_CAPABILITIES.canServeLive).toBe(false);
    expect(KAGGLE_BATCH_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    expect(rejectLiveWorkloadOnKaggle()).toMatchObject({ allowed: false, code: "KAGGLE_BATCH_ONLY" });

    // Batch & RAG -> wybiera Kaggle ($0), Live & refleks -> nigdy Kaggle!
    expect(routeWorkloadToMeshProvider("batch_background").selectedProvider).toBe("kaggle");
    expect(routeWorkloadToMeshProvider("embeddings_rag").selectedProvider).toBe("kaggle");
    const liveDec = routeWorkloadToMeshProvider("live_conversation");
    const reflexDec = routeWorkloadToMeshProvider("fast_reflex");
    expect(liveDec.selectedProvider).not.toBe("kaggle");
    expect(liveDec.fallbackChain).not.toContain("kaggle");
    expect(reflexDec.selectedProvider).not.toBe("kaggle");
    expect((await requestSeamlessProviderSwitch("kaggle")).ok).toBe(false);

    // Offload wsadowy przez AutonomousSupervisor (Smart CU Saver -> 0 Colab CU)
    await startAutonomousSupervisor();
    const off = await offloadHeavyBatchToKaggle({
      title: "RAG Build",
      taskKind: "rag_index_build",
      prompts: ["Indeksuj dokumentację projektu"],
    });
    expect(off.ok).toBe(true);
    expect(off.job?.kernelSlug).toBe("artur_mesh/rag-build");
    expect(getKaggleQueueSummary().activeGpuJobsCount).toBe(1);

    // OTA updater wykrywa nową wersję v5.2.0-jarvis-mesh-4 względem zainstalowanej v5.1.0
    const upd = await checkGithubApkUpdate({
      currentVersion: "5.1.0",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            tag_name: "v5.2.0-jarvis-mesh-4",
            html_url: "https://github.com/Talent620/Jarvis/releases/tag/v5.2.0-jarvis-mesh-4",
            assets: [
              {
                name: "jarvis-apex-v4.apk",
                browser_download_url:
                  "https://github.com/Talent620/Jarvis/releases/download/v5.2.0-jarvis-mesh-4/jarvis-apex-v4.apk",
                size: 9400000,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    expect(upd.updateAvailable).toBe(true);
    expect(upd.latestVersion).toBe("5.2.0");
  });
});
