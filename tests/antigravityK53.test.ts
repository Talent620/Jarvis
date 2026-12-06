import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import {
  ANTIGRAVITY_LAPTOP_PRESETS,
  formatAntigravityStatusText,
} from "../src/lib/antigravityK53";
import { isClassified, requiresFreshConsent, riskOf } from "../src/lib/permissions";
import { evaluateFeatureGate } from "../src/lib/readinessGate";
import { resolveScreen } from "../src/lib/navIntent";
import { duplicateCenterIds, allCenterIds } from "../src/lib/centerModel";
import { selectToolsForIntent } from "../src/lib/toolSelector";
import { toolDefs } from "../src/lib/tools";

const require = createRequire(import.meta.url);
const {
  parseCpuInfo,
  parseMemInfo,
  isElfBinary,
  isWrapperScript,
  buildAgyEnv,
  createAntigravityK53Manager,
} = require("../electron/antigravity-k53.cjs");

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

const K53_CPUINFO = `
processor\t: 0
vendor_id\t: AuthenticAMD
cpu family\t: 18
model name\t: AMD A6-3420M APU with Radeon(tm) HD Graphics
flags\t\t: fpu vme de pse tsc msr pae mce cx8 apic sep mtrr pge mca cmov pat pse36 clflush mmx fxsr sse sse2 ht syscall nx mmxext fxsr_opt pdpe1gb rdtscp lm 3dnowext 3dnow constant_tsc rep_good nopl nonstop_tsc cpuid extd_apicid aperfmperf pni monitor cx16 popcnt lahf_lm cmp_legacy svm extapic cr8_legacy abm sse4a misalignsse 3dnowprefetch osvw ibs skinit wdt hw_pstate vmmcall npt lbrv svm_lock nrip_save pausefilter
processor\t: 1
model name\t: AMD A6-3420M APU with Radeon(tm) HD Graphics
`;

const MODERN_CPUINFO = `
processor\t: 0
model name\t: Intel(R) Core(TM) i7-10710U CPU @ 1.10GHz
flags\t\t: fpu sse4_2 pclmulqdq aes avx avx2
`;

const K53_MEMINFO = `
MemTotal:        3570000 kB
MemFree:          310000 kB
MemAvailable:    1240000 kB
SwapTotal:       2097148 kB
SwapFree:        1900000 kB
`;

const LOW_MEMINFO = `
MemTotal:        3570000 kB
MemFree:          110000 kB
MemAvailable:     210000 kB
`;

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-agy-k53-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Antigravity K53 Backend & Hardware Compatibility", () => {
  it("wykrywa AMD A6-3420M (ASUS K53TK) i brakujące flagi pclmulqdq/aes/avx wymagające QEMU", () => {
    const k53 = parseCpuInfo(K53_CPUINFO);
    expect(k53.modelName).toContain("AMD A6-3420M");
    expect(k53.cores).toBe(2);
    expect(k53.isLegacyAmdLlano).toBe(true);
    expect(k53.needsQemuCompat).toBe(true);
    expect(k53.missingAgyFlags).toEqual(["pclmulqdq", "aes", "avx"]);

    const modern = parseCpuInfo(MODERN_CPUINFO);
    expect(modern.needsQemuCompat).toBe(false);
    expect(modern.missingAgyFlags).toEqual([]);
  });

  it("parsuje /proc/meminfo i wykrywa tryb 4 GB RAM", () => {
    const mem = parseMemInfo(K53_MEMINFO);
    expect(mem.totalMB).toBe(3486);
    expect(mem.availableMB).toBe(1211);
    expect(mem.isLowMemory4GB).toBe(true);
  });

  it("ustawia bezpieczne środowisko GOMEMLIMIT=768MiB, GOGC=50, AGY_CLI_DISABLE_AUTO_UPDATE i zachowuje DISPLAY/DBUS", () => {
    const env = buildAgyEnv(
      {
        PATH: "/usr/bin:/bin",
        DISPLAY: ":0",
        XAUTHORITY: "/home/artur/.Xauthority",
        DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus",
      },
      "/home/artur",
    );
    expect(env.GOMEMLIMIT).toBe("768MiB");
    expect(env.GOGC).toBe("50");
    expect(env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe("true");
    expect(env.PATH.startsWith("/home/artur/.local/bin:")).toBe(true);
    expect(env.DISPLAY).toBe(":0");
    expect(env.XAUTHORITY).toBe("/home/artur/.Xauthority");
    expect(env.DBUS_SESSION_BUS_ADDRESS).toBe("unix:path=/run/user/1000/bus");
  });

  it("owija surową binarkę ELF `agy` -> `agy.real` z zachowaniem idempotencji i konfiguruje MCP + systemd", () => {
    const home = makeTmpDir();
    const binDir = path.join(home, ".local", "bin");
    const systemdDir = path.join(home, ".config", "systemd", "user");
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(systemdDir, { recursive: true });

    const agyBin = path.join(binDir, "agy");
    // Nagłówek ELF + fake payload
    fs.writeFileSync(agyBin, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]));
    fs.chmodSync(agyBin, 0o755);

    const qemuMock = path.join(binDir, "qemu-x86_64");
    fs.writeFileSync(qemuMock, "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });

    const unitPath = path.join(systemdDir, "antigravity-cli-daemon.service");
    fs.writeFileSync(
      unitPath,
      "[Unit]\nDescription=Agy\n[Service]\nExecStart=" + binDir + "/agy.real daemon\n[Install]\nWantedBy=default.target\n",
    );

    const mgr = createAntigravityK53Manager({
      rootDir: REPO_ROOT,
      resourcesDir: REPO_ROOT,
      homeDir: home,
      platform: "linux",
      env: { PATH: `${binDir}:/usr/bin:/bin`, DISPLAY: ":0" },
      procCpuInfo: K53_CPUINFO,
      procMemInfo: K53_MEMINFO,
    });

    const before = mgr.getStatus();
    expect(before.agy.installed).toBe(true);
    expect(before.agy.isElf).toBe(true);
    expect(before.agy.wrapped).toBe(false);
    expect(before.k53Ready).toBe(false);

    const wrapRes = mgr.ensureWrapper();
    expect(wrapRes.ok).toBe(true);
    expect(wrapRes.patchedSystemd).toBe(true);
    expect(fs.existsSync(path.join(binDir, "agy.real"))).toBe(true);
    expect(isElfBinary(path.join(binDir, "agy.real"))).toBe(true);
    expect(isWrapperScript(agyBin)).toBe(true);

    const patchedUnit = fs.readFileSync(unitPath, "utf8");
    expect(patchedUnit).toContain(`ExecStart=${agyBin}`);
    expect(patchedUnit).toContain("AGY_CLI_DISABLE_AUTO_UPDATE=true");
    expect(patchedUnit).toContain("GOMEMLIMIT=768MiB");

    // Rejestracja MCP z zachowaniem innych istniejących serwerów
    const mcpDir = path.join(home, ".gemini", "config");
    fs.mkdirSync(mcpDir, { recursive: true });
    fs.writeFileSync(
      path.join(mcpDir, "mcp_config.json"),
      JSON.stringify({ mcpServers: { existing: { command: "node", args: ["other.js"] } } }),
    );

    const mcpRes = mgr.configureLaptopMcp({ enabled: true });
    expect(mcpRes.ok).toBe(true);

    const writtenMcp = JSON.parse(fs.readFileSync(path.join(mcpDir, "mcp_config.json"), "utf8"));
    expect(writtenMcp.mcpServers.existing).toEqual({ command: "node", args: ["other.js"] });
    expect(writtenMcp.mcpServers["jarvis-laptop"].args[0]).toContain("laptop-mcp-server.mjs");
    expect(writtenMcp.mcpServers["jarvis-laptop"].env.DISPLAY).toBe(":0");

    const agySettings = JSON.parse(fs.readFileSync(path.join(home, ".gemini", "antigravity-cli", "settings.json"), "utf8"));
    expect(agySettings.runningLightSpeed).toBe("off");
    expect(agySettings.allowNonWorkspaceAccess).toBe(true);

    const after = mgr.getStatus();
    expect(after.k53Ready).toBe(true);
    expect(after.canControlLaptop).toBe(true);
    expect(after.issues).toEqual([]);
  });

  it("egzekwuje guard pamięci RAM (< 300 MB) oraz potrafi uruchamiać i strumieniować zadanie `agy` w środku JARVIS-a", async () => {
    const home = makeTmpDir();
    const binDir = path.join(home, ".local", "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, "qemu-x86_64"), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    // Symulacja owiniętego wrappera `agy`, który używa qemu-x86_64 w nagłówku
    fs.writeFileSync(
      path.join(binDir, "agy"),
      "#!/usr/bin/env bash\n# qemu-x86_64 compat mock\necho \"MOCK_AGY_OK:$*\"\n",
      { mode: 0o755 },
    );

    const lowRamMgr = createAntigravityK53Manager({
      rootDir: REPO_ROOT,
      resourcesDir: REPO_ROOT,
      homeDir: home,
      platform: "linux",
      env: { PATH: `${binDir}:/usr/bin:/bin` },
      procCpuInfo: K53_CPUINFO,
      procMemInfo: LOW_MEMINFO,
    });
    const denied = await lowRamMgr.runTask({ prompt: "test" });
    expect(denied.ok).toBe(false);
    expect(denied.code).toBe("LOW_MEMORY");

    const chunks: string[] = [];
    const okMgr = createAntigravityK53Manager({
      rootDir: REPO_ROOT,
      resourcesDir: REPO_ROOT,
      homeDir: home,
      platform: "linux",
      env: { PATH: `${binDir}:/usr/bin:/bin` },
      procCpuInfo: K53_CPUINFO,
      procMemInfo: K53_MEMINFO,
      onOutput: (ev: { chunk: string }) => chunks.push(ev.chunk),
    });

    const runRes = await okMgr.runTask({ prompt: "Otwórz Firefox" });
    expect(runRes.ok).toBe(true);
    expect(runRes.stdout).toContain("MOCK_AGY_OK:-p Otwórz Firefox");
    expect(chunks.join("")).toContain("MOCK_AGY_OK");
  });

  it("scripts/agy-compat-wrapper.sh przechodzi walidację składni bash -n", () => {
    const wrapper = path.join(REPO_ROOT, "scripts", "agy-compat-wrapper.sh");
    expect(() => execFileSync("bash", ["-n", wrapper], { stdio: "pipe" })).not.toThrow();
  });

  it("scripts/laptop-mcp-server.mjs obsługuje JSON-RPC initialize, tools/list i chroni laptop_power bez JARVIS_MCP_ALLOW_POWER=1", async () => {
    const serverPath = path.join(REPO_ROOT, "scripts", "laptop-mcp-server.mjs");
    const child = spawn(process.execPath, [serverPath], {
      env: { ...process.env, JARVIS_MCP_ALLOW_POWER: "0" },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const responses: Array<Record<string, unknown>> = [];
    let buf = "";

    const nextResponse = () =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("MCP server timeout")), 5000);
        const check = () => {
          const idx = buf.indexOf("\n");
          if (idx >= 0) {
            clearTimeout(timer);
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            const parsed = JSON.parse(line);
            responses.push(parsed);
            resolve(parsed);
          }
        };
        child.stdout.on("data", (d) => {
          buf += String(d);
          check();
        });
        check();
      });

    try {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n");
      const init = await nextResponse();
      expect((init.result as Record<string, unknown>).protocolVersion).toBe("2024-11-05");

      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n");
      const list = await nextResponse();
      const tools = ((list.result as Record<string, unknown>).tools as Array<{ name: string }>).map((t) => t.name);
      expect(tools).toEqual(
        expect.arrayContaining([
          "laptop_diagnose",
          "laptop_windows_list",
          "laptop_launch_app",
          "laptop_mouse_action",
          "laptop_type_text",
          "laptop_volume",
          "laptop_power",
        ]),
      );

      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "laptop_power", arguments: { action: "shutdown" } },
        }) + "\n",
      );
      const powerCall = await nextResponse();
      const powerText = (((powerCall.result as Record<string, unknown>).content as Array<{ text: string }>)[0] || {}).text;
      expect(powerText).toContain("JARVIS_MCP_ALLOW_POWER=1");
    } finally {
      child.kill("SIGTERM");
    }
  });
});

describe("Antigravity K53 Integracja UI, Narzędzia i Bezpieczeństwo", () => {
  it("ekran `antigravity` jest dostępny w centerModel, navIntent i readinessGate", () => {
    expect(duplicateCenterIds()).toEqual([]);
    expect(allCenterIds()).toContain("antigravity");
    expect(resolveScreen("otwórz antigravity k53")?.id).toBe("antigravity");

    expect(evaluateFeatureGate("antigravity", { desktop: false, online: false, brainStage: "unconfigured" }).locked).toBe(true);
    expect(evaluateFeatureGate("antigravity", { desktop: true, online: false, brainStage: "unconfigured" }).locked).toBe(false);
  });

  it("narzędzia antigravity_k53_* są zarejestrowane w tools, permissions i toolSelector", () => {
    const names = toolDefs.map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining(["antigravity_k53_status", "antigravity_k53_setup", "antigravity_k53_run"]));

    expect(isClassified("antigravity_k53_status")).toBe(true);
    expect(riskOf("antigravity_k53_status")).toBe("read");
    expect(riskOf("antigravity_k53_setup")).toBe("outbound");
    expect(riskOf("antigravity_k53_run")).toBe("outbound");
    expect(requiresFreshConsent("antigravity_k53_run")).toBe(true);

    const picked = selectToolsForIntent("uruchom antigravity na laptopie k53", toolDefs).map((d) => d.name);
    expect(picked).toEqual(expect.arrayContaining(["antigravity_k53_status", "antigravity_k53_run"]));
    expect(ANTIGRAVITY_LAPTOP_PRESETS.length).toBeGreaterThanOrEqual(4);
    expect(formatAntigravityStatusText(null)).toContain("ASUS K53TK");
  });
});
