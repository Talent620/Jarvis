// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import { toolDefs, runTool } from "../src/lib/tools";
import { riskOf, grantOutboundScope, setConsentHandler } from "../src/lib/permissions";
import { selectToolsForIntent } from "../src/lib/toolSelector";

const require = createRequire(import.meta.url);
const { resolveCandidates } = require("../electron/launch-app.cjs") as {
  resolveCandidates: (name: string) => { empty: boolean; candidates: string[][] };
};
const {
  linuxPower,
  linuxDiagnostics,
  linuxHardwareHealth,
  linuxAudioDevices,
  linuxSetAudioDevice,
} = require("../electron/linux-system.cjs");
const { createDesktopDoctor } = require("../electron/desktop-doctor.cjs");

type FakeResult = { ok: boolean; code: number | string; stdout: string; stderr: string };

function makeRunner(map: Record<string, FakeResult>) {
  const calls: string[] = [];
  const run = async (cmd: string, args: string[] = []): Promise<FakeResult> => {
    const key = `${cmd} ${args.join(" ")}`.trim();
    calls.push(key);
    if (map[key]) return map[key];
    if (map[cmd]) return map[cmd];
    return { ok: false, code: "ENOENT", stdout: "", stderr: "not found" };
  };
  return { run, calls };
}

describe("LXQt / OptiPlex real hardware polish", () => {
  beforeEach(() => {
    grantOutboundScope("*");
    setConsentHandler(async () => ({ allow: true, remember: false }));
  });

  afterEach(() => {
    setConsentHandler(null);
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
  });

  it("launch-app.cjs wspiera LXQt (featherpad, lxqt-config, qps, qterminal, pcmanfm-qt) i natywne antigravity", () => {
    expect(resolveCandidates("notatnik").candidates[0]).toEqual(["featherpad"]);
    expect(resolveCandidates("ustawienia").candidates[0]).toEqual(["lxqt-config"]);
    expect(resolveCandidates("monitor").candidates[0]).toEqual(["qps"]);
    expect(resolveCandidates("terminal").candidates.some((c) => c[0] === "qterminal")).toBe(true);
    expect(resolveCandidates("pcmanfm").candidates[0]).toEqual(["pcmanfm-qt"]);
    expect(resolveCandidates("antigravity").candidates[0]).toEqual(["antigravity"]);
    expect(resolveCandidates("brave").candidates[0]).toEqual(["brave-browser"]);
  });

  it("linuxPower obsługuje xscreensaver-command / lxqt-leave jako fallback LXQt", async () => {
    const { run, calls } = makeRunner({
      "xscreensaver-command -lock": { ok: true, code: 0, stdout: "", stderr: "" },
      "lxqt-leave --logout": { ok: true, code: 0, stdout: "", stderr: "" },
    });
    expect(await linuxPower("lock", { run })).toBe("ok");
    expect(calls).toEqual(["loginctl lock-session", "xdg-screensaver lock", "xscreensaver-command -lock"]);
    expect(await linuxPower("logoff", { run })).toBe("ok");
    expect(calls[calls.length - 1]).toBe("lxqt-leave --logout");
  });

  it("linuxDiagnostics wykrywa qterminal na LXQt", async () => {
    const { run } = makeRunner({
      "qterminal --version": { ok: true, code: 0, stdout: "qterminal 1.4.0", stderr: "" },
    });
    const diag = await linuxDiagnostics({
      run,
      env: { XDG_SESSION_TYPE: "x11", XDG_CURRENT_DESKTOP: "LXQt", DISPLAY: ":0" },
      readFile: () => 'PRETTY_NAME="Ubuntu 24.04.5 LTS"\n',
      readdir: () => [],
    });
    const term = diag.items.find((i: { id: string }) => i.id === "terminal");
    expect(term?.status).toBe("available");
    expect(term?.detail).toContain("qterminal");
  });

  it("linuxHardwareHealth wykrywa temperatury CPU, konflikt ZRAM+swappiness oraz dysk USB", async () => {
    const { run } = makeRunner({
      "sensors": {
        ok: true,
        code: 0,
        stdout: "Package id 0:  +82.5°C  (high = +93.0°C)\nCore 0:        +79.0°C\n",
        stderr: "",
      },
      "lsblk -dno NAME,TRAN,MODEL,SIZE": {
        ok: true,
        code: 0,
        stdout: "sda usb DataTraveler 3.0 115,5G\nzram0   3,8G\n",
        stderr: "",
      },
      "df -P -h /": {
        ok: true,
        code: 0,
        stdout: "Filesystem Size Used Avail Use% Mounted on\n/dev/sda3 113G 21G 91G 19% /\n",
        stderr: "",
      },
      "ip -br addr": {
        ok: true,
        code: 0,
        stdout: "lo UNKNOWN 127.0.0.1/8\nwlx1 UP 192.168.1.71/24\n",
        stderr: "",
      },
      "pactl list short sinks": {
        ok: true,
        code: 0,
        stdout: "48\talsa_output.usb-Jabra.analog-stereo\tPipeWire\ts16le\tSUSPENDED\n",
        stderr: "",
      },
      "pactl list short sources": {
        ok: true,
        code: 0,
        stdout: "49\talsa_input.usb-Jabra.mono\tPipeWire\ts16le\tSUSPENDED\n",
        stderr: "",
      },
      "pactl get-default-sink": { ok: true, code: 0, stdout: "alsa_output.usb-Jabra.analog-stereo\n", stderr: "" },
      "pactl get-default-source": { ok: true, code: 0, stdout: "alsa_input.usb-Jabra.mono\n", stderr: "" },
      "pactl get-source-mute @DEFAULT_SOURCE@": { ok: true, code: 0, stdout: "Mute: no\n", stderr: "" },
    });

    const files: Record<string, string> = {
      "/etc/os-release": 'PRETTY_NAME="Ubuntu 24.04.5 LTS"\n',
      "/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor": "performance\n",
      "/proc/meminfo": "MemTotal:        8011648 kB\nMemAvailable:    6291456 kB\nSwapTotal:       4005820 kB\n",
      "/proc/swaps": "Filename\tType\tSize\tUsed\tPriority\n/dev/zram0\tpartition\t4005820\t0\t5\n",
      "/proc/sys/vm/swappiness": "10\n",
    };

    const h = await linuxHardwareHealth({
      run,
      env: { XDG_SESSION_TYPE: "x11", XDG_CURRENT_DESKTOP: "LXQt", DISPLAY: ":0" },
      readFile: (p: string) => {
        if (p in files) return files[p];
        throw new Error("ENOENT");
      },
      readdir: () => [],
      cpus: () => [{ model: "Intel(R) Core(TM) i5-3570S CPU @ 3.10GHz" }, {}, {}, {}],
      loadavg: () => [0.5, 0.7, 0.8],
    });

    expect(h.ok).toBe(true);
    expect(h.cpu.cores).toBe(4);
    expect(h.cpu.governor).toBe("performance");
    expect(h.thermal.maxTempC).toBe(82.5);
    expect(h.thermal.status).toBe("warn");
    expect(h.memory.zramActive).toBe(true);
    expect(h.memory.swappiness).toBe(10);
    expect(h.memory.swappinessConflict).toBe(true);
    expect(h.memory.fixHint).toContain("vm.swappiness=100");
    expect(h.storage.isUsbRoot).toBe(true);
    expect(h.audio?.defaultSink).toContain("Jabra");
  });

  it("linuxAudioDevices i linuxSetAudioDevice listują i przełączają urządzenia po fragmencie nazwy", async () => {
    let curSink = "alsa_output.pci-0000.analog-stereo";
    let curSource = "alsa_input.pci-0000.analog-stereo";
    const run = async (cmd: string, args: string[] = []): Promise<FakeResult> => {
      const k = `${cmd} ${args.join(" ")}`.trim();
      if (k === "pactl list short sinks") {
        return {
          ok: true,
          code: 0,
          stdout: "48\talsa_output.usb-Jabra_Link_370.analog-stereo\tPipeWire\ts16le\tSUSPENDED\n50\talsa_output.pci-0000.analog-stereo\tPipeWire\ts32le\tSUSPENDED\n",
          stderr: "",
        };
      }
      if (k === "pactl list short sources") {
        return {
          ok: true,
          code: 0,
          stdout: "48\talsa_output.usb-Jabra_Link_370.analog-stereo.monitor\tPipeWire\ts16le\tSUSPENDED\n49\talsa_input.usb-Jabra_Link_370.mono\tPipeWire\ts16le\tSUSPENDED\n51\talsa_input.pci-0000.analog-stereo\tPipeWire\ts32le\tSUSPENDED\n",
          stderr: "",
        };
      }
      if (k === "pactl get-default-sink") return { ok: true, code: 0, stdout: `${curSink}\n`, stderr: "" };
      if (k === "pactl get-default-source") return { ok: true, code: 0, stdout: `${curSource}\n`, stderr: "" };
      if (k === "pactl get-source-mute @DEFAULT_SOURCE@") return { ok: true, code: 0, stdout: "Mute: nie\n", stderr: "" };
      if (cmd === "pactl" && args[0] === "set-default-sink") {
        curSink = args[1];
        return { ok: true, code: 0, stdout: "", stderr: "" };
      }
      if (cmd === "pactl" && args[0] === "set-default-source") {
        curSource = args[1];
        return { ok: true, code: 0, stdout: "", stderr: "" };
      }
      return { ok: false, code: "ENOENT", stdout: "", stderr: "" };
    };

    const list = await linuxAudioDevices({ run });
    expect(list.ok).toBe(true);
    expect(list.sourceMuted).toBe(false);
    expect(list.sinks).toHaveLength(2);
    expect(list.microphones).toHaveLength(2); // bez .monitor!

    const sw = await linuxSetAudioDevice({ kind: "sink", target: "jabra" }, { run });
    expect(sw.ok).toBe(true);
    expect(sw.verified).toBe(true);
    expect(sw.currentDefault).toBe("alsa_output.usb-Jabra_Link_370.analog-stereo");

    const swMic = await linuxSetAudioDevice({ kind: "input", target: "49" }, { run });
    expect(swMic.ok).toBe(true);
    expect(swMic.verified).toBe(true);
    expect(swMic.currentDefault).toBe("alsa_input.usb-Jabra_Link_370.mono");
  });

  it("desktop-doctor raportuje hardware_thermal, memory_zram (konflikt swappiness) i audio_devices", async () => {
    const { run } = makeRunner({
      "wpctl get-volume @DEFAULT_AUDIO_SINK@": { ok: true, code: 0, stdout: "Volume: 0.40\n", stderr: "" },
      "df -P -h /": { ok: true, code: 0, stdout: "Filesystem Size Used Avail Use% Mounted on\n/dev/sda3 113G 21G 91G 19% /\n", stderr: "" },
      "qterminal --version": { ok: true, code: 0, stdout: "1.4.0", stderr: "" },
      "sensors": { ok: true, code: 0, stdout: "Package id 0: +40.0°C\n", stderr: "" },
      "pactl get-default-sink": { ok: true, code: 0, stdout: "alsa_output.usb-Jabra\n", stderr: "" },
      "pactl get-default-source": { ok: true, code: 0, stdout: "alsa_input.usb-Jabra\n", stderr: "" },
      "pactl get-source-mute @DEFAULT_SOURCE@": { ok: true, code: 0, stdout: "Mute: yes\n", stderr: "" },
    });
    const doc = createDesktopDoctor({
      platform: "linux",
      env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" },
      run,
      readFile: (p: string) => {
        if (p === "/proc/meminfo") return "MemTotal: 8011648 kB\nMemAvailable: 6291456 kB\nSwapTotal: 4005820 kB\n";
        if (p === "/proc/swaps") return "/dev/zram0 partition 4005820 0 5\n";
        if (p === "/proc/sys/vm/swappiness") return "10\n";
        throw new Error("ENOENT");
      },
    });
    const rep = await doc.diagnose();
    const byId = Object.fromEntries(rep.checks.map((c: { id: string }) => [c.id, c]));
    expect(byId.terminal.detail).toContain("qterminal");
    expect(byId.hardware_thermal.status).toBe("ok");
    expect(byId.memory_zram.status).toBe("warn");
    expect(byId.memory_zram.fixHint).toContain("vm.swappiness=100");
    expect(byId.audio_devices.status).toBe("warn"); // mikrofon wyciszony
    expect(byId.audio_devices.detail).toContain("WYCISZONY");
  });

  it("nowe narzędzia hardware_health i audio_switch mają poprawne schematy, riskOf, selector i runTool", async () => {
    const names = new Set(toolDefs.map((d) => d.name));
    expect(names.has("hardware_health")).toBe(true);
    expect(names.has("audio_switch")).toBe(true);
    expect(riskOf("hardware_health")).toBe("read");
    expect(riskOf("audio_switch")).toBe("outbound");

    const selected = selectToolsForIntent("sprawdź temperaturę procesora i przełącz mikrofon jabra", toolDefs).map((d) => d.name);
    expect(selected).toContain("hardware_health");
    expect(selected).toContain("audio_switch");

    expect(await runTool("hardware_health", {})).toMatch(/desktopow/i);
    expect(await runTool("audio_switch", { action: "list" })).toMatch(/desktopow/i);

    (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop = {
      platform: "linux",
      hardwareHealth: async () => ({
        ok: true,
        distro: "Ubuntu 24.04.5 LTS",
        desktopEnv: "LXQt",
        cpu: { model: "i5-3570S", cores: 4, governor: "performance", loadAvg: [0.4, 0.5, 0.6] },
        thermal: { status: "ok", packageTempC: 40, maxTempC: 40, sensors: [{ label: "Package id 0", tempC: 40 }] },
        memory: { totalRamGb: 7.6, availableRamGb: 6.1, zramActive: true, zramGb: 3.8, swappiness: 100, swappinessConflict: false },
        gpu: { gpu: "Intel HD 2500", vramGb: 0 },
        storage: { rootSummary: "21G / 113G (19%), wolne 91G", disks: ["sda usb Kingston"], isUsbRoot: true },
        network: { up: ["wlx UP 192.168.1.71/24"] },
        audio: { defaultSink: "Jabra", defaultSource: "Jabra", sourceMuted: false, volumePercent: 40 },
      }),
      audioDevices: async () => ({
        ok: true,
        volumePercent: 40,
        volumeMuted: false,
        sourceMuted: false,
        sinks: [{ id: "48", name: "Jabra_Link_370", driver: "PipeWire", spec: "s16le", state: "SUSPENDED", isMonitor: false, isDefault: true }],
        microphones: [{ id: "49", name: "Jabra_Mic", driver: "PipeWire", spec: "s16le", state: "SUSPENDED", isMonitor: false, isDefault: true }],
      }),
      audioSetDevice: async ({ kind, target }: { kind: string; target: string }) => ({
        ok: true,
        kind,
        verified: true,
        selected: { id: "48", name: `device-${target}` },
      }),
    };

    const healthOut = await runTool("hardware_health", {});
    expect(healthOut).toContain("i5-3570S");
    expect(healthOut).toContain("40°C");

    const listOut = await runTool("audio_switch", { action: "list" });
    expect(listOut).toContain("Jabra_Link_370");

    const swOut = await runTool("audio_switch", { action: "set_output", target: "jabra" });
    expect(swOut).toContain("[SUCCESS]");
    expect(swOut).toContain("device-jabra");
  });
});
