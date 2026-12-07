// @vitest-environment node
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLiveVoiceServer } from "../live-voice/server.mjs";
import {
  buildKaggleBatchScript,
  checkKaggleAvailability,
  collectKaggleJobArtifacts,
  getKaggleQueueSummary,
  getKaggleQuotaWindowUtc,
  KAGGLE_CAPABILITIES,
  KAGGLE_MAX_CONCURRENT_GPU_JOBS,
  markKaggleJobInterrupted,
  pollKaggleJob,
  recordKaggleQuotaUsageHours,
  rejectLiveWorkloadOnKaggle,
  resetKaggleProviderForTests,
  resumeInterruptedKaggleJob,
  setKaggleLiveBridge,
  submitKaggleJob,
} from "../src/lib/kaggleProvider";

const require = createRequire(import.meta.url);
const kaggleBridge = require("../electron/kaggle-bridge.cjs") as {
  redactSecrets: (text: string) => string;
  kaggleStatus: (opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kagglePushJob: (jobSpec: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleGetJobStatus: (slug: string, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  kaggleDownloadOutput: (slug: string, destDir: string, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
};

function createFakeKaggleCliStub(rootDir: string, metaLogFile: string): string {
  const stubPath = path.join(rootDir, "kaggle");
  const script = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("Kaggle API 1.6.17");
  process.exit(0);
}
if (args[0] === "kernels" && args[1] === "list") {
  console.log("ref\\ntestuser/sample");
  process.exit(0);
}
if (args[0] === "kernels" && args[1] === "push") {
  const pIdx = args.indexOf("-p");
  const dir = pIdx >= 0 ? args[pIdx + 1] : "";
  const metaPath = path.join(dir, "kernel-metadata.json");
  const metaRaw = fs.readFileSync(metaPath, "utf8");
  fs.appendFileSync(${JSON.stringify(metaLogFile)}, metaRaw + "\\n---END-META---\\n");
  const meta = JSON.parse(metaRaw);
  console.log("Kernel pushed KGAT_FAKE_LEAK_TOKEN_987654 at https://www.kaggle.com/code/" + meta.id);
  process.exit(0);
}
if (args[0] === "kernels" && args[1] === "status") {
  console.log(args[2] + ' has status "complete"');
  process.exit(0);
}
if (args[0] === "kernels" && args[1] === "output") {
  const pIdx = args.indexOf("-p");
  const dest = pIdx >= 0 ? args[pIdx + 1] : process.cwd();
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, "jarvis_result.json"), JSON.stringify({ ok: true, slug: args[2] }));
  console.log("Downloaded jarvis_result.json");
  process.exit(0);
}
console.error("Unsupported args: " + args.join(" "));
process.exit(2);
`;
  fs.writeFileSync(stubPath, script, { encoding: "utf8", mode: 0o755 });
  fs.chmodSync(stubPath, 0o755);
  return stubPath;
}

describe("P2 — Kaggle T4×2 Free Compute Bridge, Quota Ledger, Checkpointing & Loopback Guard", () => {
  let tmpRoot = "";

  beforeEach(() => {
    resetKaggleProviderForTests();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-kaggle-test-"));
  });

  afterEach(() => {
    resetKaggleProviderForTests();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("wykonuje realny stub CLI przez execFile (kaggle-bridge.cjs), wymusza NvidiaTeslaT4 i redaguje sekrety", async () => {
    const metaLog = path.join(tmpRoot, "pushed-meta.log");
    const stubBin = createFakeKaggleCliStub(tmpRoot, metaLog);
    const outDir = path.join(tmpRoot, "outputs");
    const env = { ...process.env, KAGGLE_API_TOKEN: "KGAT_live_secret_token_abcdef", KAGGLE_USERNAME: "artur_test" }; // secret-scan-allow

    const st = await kaggleBridge.kaggleStatus({ binOverride: stubBin, env });
    expect(st.ok).toBe(true);
    expect(st.installed).toBe(true);
    expect(st.authenticated).toBe(true);
    expect(st.username).toBe("artur_test");

    const pushed = await kaggleBridge.kagglePushJob(
      {
        id: "artur_test/jarvis-eval",
        title: "Jarvis Eval",
        code: "print('eval')",
        enableGpu: true,
      },
      { binOverride: stubBin, env },
    );
    expect(pushed.ok).toBe(true);
    expect((pushed.metadata as Record<string, unknown>).enable_gpu).toBe(true);
    expect((pushed.metadata as Record<string, unknown>).machine_shape).toBe("NvidiaTeslaT4");
    expect(String(pushed.rawOutput)).not.toContain("KGAT_FAKE_LEAK_TOKEN_987654");
    expect(String(pushed.rawOutput)).toContain("[REDACTED:KAGGLE_TOKEN]");

    const loggedMeta = fs.readFileSync(metaLog, "utf8").split("---END-META---")[0].trim();
    const parsedMeta = JSON.parse(loggedMeta);
    expect(parsedMeta.machine_shape).toBe("NvidiaTeslaT4");
    expect(parsedMeta.enable_gpu).toBe(true);

    const jobSt = await kaggleBridge.kaggleGetJobStatus("artur_test/jarvis-eval", { binOverride: stubBin, env });
    expect(jobSt.ok).toBe(true);
    expect(jobSt.status).toBe("complete");

    const dl = await kaggleBridge.kaggleDownloadOutput("artur_test/jarvis-eval", outDir, {
      binOverride: stubBin,
      env,
      allowedRoot: tmpRoot,
      allowCustomDest: true,
    });
    expect(dl.ok).toBe(true);
    expect((dl.files as string[]).some((f) => f.endsWith("jarvis_result.json"))).toBe(true);

    const scrubbed = kaggleBridge.redactSecrets('{"username":"u","key":"supersecret123"} KAGGLE_API_TOKEN=KGAT_xyz987654321');
    expect(scrubbed).not.toContain("supersecret123");
    expect(scrubbed).not.toContain("KGAT_xyz987654321");
  });

  it("egzekwuje reset sobotni 00:00 UTC, 30h limit tygodniowy, maks. 2 zadania GPU, checkpoint/resume i odrzuca ruch Live", () => {
    expect(KAGGLE_CAPABILITIES.canServeLive).toBe(false);
    expect(rejectLiveWorkloadOnKaggle()).toMatchObject({ allowed: false, code: "KAGGLE_BATCH_ONLY" });

    // Środa 2026-12-09 15:00 UTC -> okno zaczyna się w sobotę 2026-12-05 00:00:00 UTC, reset 2026-12-12 00:00:00 UTC
    const wed = Date.UTC(2026, 11, 9, 15, 0, 0);
    const win = getKaggleQuotaWindowUtc(wed);
    expect(new Date(win.startUtc).toISOString()).toBe("2026-12-05T00:00:00.000Z");
    expect(new Date(win.nextResetUtc).toISOString()).toBe("2026-12-12T00:00:00.000Z");

    const q = recordKaggleQuotaUsageHours(30, wed);
    expect(q.remainingGpuHoursThisWeek).toBe(0);
    const summary = getKaggleQueueSummary(wed);
    expect(summary.canSubmitNewGpuJob).toBe(false);
    expect(summary.blockReason).toMatch(/Wyczerpano tygodniowy limit/i);

    const script = buildKaggleBatchScript({ taskKind: "model_benchmark", title: "Bench" });
    expect(script).toContain("jarvis_checkpoint.json");
    expect(script).toContain("save_ckpt");
  });

  it("udostępnia mostek Kaggle wyłącznie dla loopback 127.0.0.1 (403 dla LAN IP) oraz obsługuje limit 2 zadań i resume", async () => {
    const metaLog = path.join(tmpRoot, "bridge-meta.log");
    const stubBin = createFakeKaggleCliStub(tmpRoot, metaLog);
    const env = { ...process.env, KAGGLE_API_TOKEN: "KGAT_bridge_secret_123456", KAGGLE_USERNAME: "artur_lan" };
    const scopedBridge = {
      kaggleStatus: () => kaggleBridge.kaggleStatus({ binOverride: stubBin, env }),
      kagglePushJob: (spec: Record<string, unknown>) => kaggleBridge.kagglePushJob(spec, { binOverride: stubBin, env }),
      kaggleGetJobStatus: (slug: string) => kaggleBridge.kaggleGetJobStatus(slug, { binOverride: stubBin, env }),
      kaggleDownloadOutput: (slug: string, dest: string) =>
        kaggleBridge.kaggleDownloadOutput(slug, dest, { binOverride: stubBin, env, allowedRoot: tmpRoot, allowCustomDest: true }),
    };

    // 1) Żądanie z LAN IP (192.168.1.50) -> 403 mimo ważnego tokenu
    const srvLan = createLiveVoiceServer({
      port: 0,
      warmup: false,
      dbPath: path.join(tmpRoot, "lan.db"),
      runtimeDir: path.join(tmpRoot, "rt-lan"),
      kaggleCliBridge: scopedBridge,
      resolveRemoteAddress: () => "192.168.1.50",
    });
    const infoLan = await srvLan.start();
    try {
      const r403 = await fetch(`${infoLan.url}/api/kaggle/status`, {
        headers: { "X-Live-Token": infoLan.token },
      });
      expect(r403.status).toBe(403);
    } finally {
      await srvLan.close();
    }

    // 2) Żądanie z loopback 127.0.0.1 -> 200 i pełny cykl kolejki GPU (max 2 + interrupt/resume + poll + output)
    const srvLocal = createLiveVoiceServer({
      port: 0,
      warmup: false,
      dbPath: path.join(tmpRoot, "local.db"),
      runtimeDir: path.join(tmpRoot, "rt-local"),
      kaggleCliBridge: scopedBridge,
      resolveRemoteAddress: () => "127.0.0.1",
    });
    const infoLocal = await srvLocal.start();
    try {
      setKaggleLiveBridge({ baseUrl: infoLocal.url, token: infoLocal.token });
      const avail = await checkKaggleAvailability();
      expect(avail.installed).toBe(true);
      expect(avail.authenticated).toBe(true);
      expect(avail.via).toBe("live_bridge");

      const j1 = await submitKaggleJob({ title: "Job 1", taskKind: "embedding_generation", enableGpu: true });
      const j2 = await submitKaggleJob({ title: "Job 2", taskKind: "code_test_eval", enableGpu: true });
      expect(j1.ok).toBe(true);
      expect(j2.ok).toBe(true);
      expect(KAGGLE_MAX_CONCURRENT_GPU_JOBS).toBe(2);

      const j3 = await submitKaggleJob({ title: "Job 3 overflow", taskKind: "batch_inference", enableGpu: true });
      expect(j3.ok).toBe(false);
      expect(j3.error).toMatch(/limit równoległych zadań GPU/i);

      const interrupted = markKaggleJobInterrupted(j1.job!.id, "item_10", "Timeout sesji");
      expect(interrupted?.status).toBe("interrupted");
      expect(interrupted?.checkpointStep).toBe("item_10");

      const resumed = await resumeInterruptedKaggleJob(j1.job!.id);
      expect(resumed.ok).toBe(true);
      expect(resumed.job?.resumeCount).toBe(1);
      expect(resumed.job?.checkpointStep).toBe("item_10");

      const polled = await pollKaggleJob(j2.job!.id);
      expect(polled.ok).toBe(true);
      expect(polled.job?.status).toBe("complete");

      const artifacts = await collectKaggleJobArtifacts(j2.job!.id, path.join(tmpRoot, "job2-artifacts"));
      expect(artifacts.ok).toBe(true);
      expect(artifacts.files.some((f) => f.endsWith("jarvis_result.json"))).toBe(true);
    } finally {
      await srvLocal.close();
    }
  });
});
