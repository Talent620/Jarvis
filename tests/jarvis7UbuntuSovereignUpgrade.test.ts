import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import {
  computePcmRms,
  extractWakeCommand,
  resetDesktopWakeForTests,
} from "../src/lib/desktopWakeWord";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

const require = createRequire(import.meta.url);
const mainEnvVault = require("../electron/main-env-vault.cjs");
const linuxSys = require("../electron/linux-system.cjs");
const safeVaultMod = require("../electron/safe-storage-vault.cjs");
const docBrainMod = require("../electron/doc-brain-fts5.cjs");
const dlGuardianMod = require("../electron/downloads-guardian.cjs");
const extInstallerMod = require("../electron/browser-bridge-installer.cjs");
const tailscaleMod = require("../electron/tailscale-mesh.cjs");

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  resetDesktopWakeForTests();
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) {
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  }
});

describe("JARVIS 7.0 — Pakiet Ubuntu Sovereign OS (Pozycje 1–7)", () => {
  it("1a. Mostek executeCloudLlmRequest usuwa uchwyt ?key= dla Gemini i wstrzykuje nagłówek x-goog-api-key", async () => {
    const fakeSecret = ["GEM", "TEST", "SECRET", "1234567890"].join("_");
    const fakeHandle = `${mainEnvVault.VAULT_HANDLE_PREFIX}gemini:0`;
    const vault = {
      resolveKeyByHandle: (h: string) => (h === fakeHandle ? { secret: fakeSecret } : null),
      redactText: (t: string) => String(t).split(fakeSecret).join("[REDACTED]"),
    };
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
      capturedUrl = url;
      capturedHeaders = init.headers;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "cześć" }] } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const res = await mainEnvVault.executeCloudLlmRequest(
      {
        url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(fakeHandle)}`,
        method: "POST",
        vaultHandle: fakeHandle,
        headers: { "Content-Type": "application/json" },
        body: "{}",
        fetchImpl,
      },
      vault,
    );

    expect(res.ok).toBe(true);
    expect(capturedUrl).not.toContain("__jarvis_main_vault__");
    expect(capturedHeaders["x-goog-api-key"]).toBe(fakeSecret);
  });

  it("1b. Mostek executeCloudLlmRequest obsługuje multipartAudio FormData dla Groq Whisper bez wycieku content-type", async () => {
    const fakeSecret = ["GRQ", "UNIT", "VAL", "9876543210"].join("_");
    const fakeHandle = `${mainEnvVault.VAULT_HANDLE_PREFIX}groq:0`;
    const vault = {
      resolveKeyByHandle: (h: string) => (h === fakeHandle ? { secret: fakeSecret } : null),
      redactText: (t: string) => String(t).split(fakeSecret).join("[REDACTED]"),
    };
    let seenAuth = "";
    let seenContentType: string | undefined;
    let seenModel = "";
    let seenFileName = "";
    const fetchImpl = async (_url: string, init: { headers: Record<string, string>; body: FormData }) => {
      seenAuth = init.headers.authorization || "";
      seenContentType = init.headers["content-type"] || init.headers["Content-Type"];
      seenModel = String(init.body.get("model") || "");
      const file = init.body.get("file") as File | null;
      seenFileName = file ? file.name : "";
      return new Response(JSON.stringify({ text: "hej jarvis otwórz terminal" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const res = await mainEnvVault.executeCloudLlmRequest(
      {
        url: "https://api.groq.com/openai/v1/audio/transcriptions",
        method: "POST",
        vaultHandle: fakeHandle,
        headers: { "Content-Type": "application/json" },
        multipartAudio: {
          base64: Buffer.from("fake-webm-audio").toString("base64"),
          filename: "nagranie.webm",
          mimeType: "audio/webm;codecs=opus",
          fields: { model: "whisper-large-v3-turbo", language: "pl", response_format: "json" },
        },
        fetchImpl,
      },
      vault,
    );

    expect(res.ok).toBe(true);
    expect(seenAuth).toBe(`Bearer ${fakeSecret}`);
    expect(seenContentType).toBeUndefined();
    expect(seenModel).toBe("whisper-large-v3-turbo");
    expect(seenFileName).toBe("nagranie.webm");
  });

  it("1c. desktopWakeWord oblicza RMS PCM poprawnie i parsuje polskie frazy wybudzające", () => {
    expect(computePcmRms([])).toBe(0);
    expect(computePcmRms([0, 0, 0, 0])).toBe(0);
    expect(computePcmRms([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5, 5);
    expect(extractWakeCommand("Hej Jarvis, jaki jest status komputera?")).toEqual({
      triggered: true,
      triggerPhrase: "hej jarvis",
      remainder: "jaki jest status komputera?",
    });
    expect(extractWakeCommand("Zwykłe zdanie bez słowa kluczowego")).toEqual({
      triggered: false,
      triggerPhrase: "",
      remainder: "",
    });
  });

  it("2. PipeWire Auto-Headset wykrywa rozjechane audio (Jabra Link 370 vs Built-in) i wyrównuje oba kanały", async () => {
    let defaultSink = "alsa_output.pci-0000_00_1b.0.analog-stereo";
    let defaultSource = "alsa_input.usb-0b0e_Jabra_Link_370_745C4B15CA49011000-00.mono-fallback";
    let micMuted = "yes";
    let volPct = 18;
    const cmds: string[] = [];

    const mockRun = async (bin: string, args: string[]) => {
      cmds.push(`${bin} ${args.join(" ")}`);
      if (args[0] === "list" && args[2] === "sinks") {
        return {
          ok: true,
          stdout: [
            "47\talsa_output.pci-0000_00_1b.0.analog-stereo\tPipeWire\ts32le 2ch 48000Hz\tSUSPENDED",
            "176\talsa_output.usb-0b0e_Jabra_Link_370_745C4B15CA49011000-00.analog-stereo\tPipeWire\ts16le 2ch 48000Hz\tSUSPENDED",
          ].join("\n"),
        };
      }
      if (args[0] === "list" && args[2] === "sources") {
        return {
          ok: true,
          stdout: [
            "48\talsa_input.pci-0000_00_1b.0.analog-stereo\tPipeWire\ts32le 2ch 48000Hz\tSUSPENDED",
            "177\talsa_input.usb-0b0e_Jabra_Link_370_745C4B15CA49011000-00.mono-fallback\tPipeWire\ts16le 1ch 16000Hz\tSUSPENDED",
          ].join("\n"),
        };
      }
      if (args[0] === "get-default-sink") return { ok: true, stdout: defaultSink };
      if (args[0] === "get-default-source") return { ok: true, stdout: defaultSource };
      if (args[0] === "get-source-mute") return { ok: true, stdout: `Mute: ${micMuted}` };
      if (args[0] === "get-sink-volume") return { ok: true, stdout: `Volume: front-left: ${volPct}%` };
      if (args[0] === "get-sink-mute") return { ok: true, stdout: "Mute: no" };
      if (args[0] === "set-default-sink") {
        defaultSink = args[1];
        return { ok: true, stdout: "" };
      }
      if (args[0] === "set-default-source") {
        defaultSource = args[1];
        return { ok: true, stdout: "" };
      }
      if (args[0] === "set-source-mute") {
        micMuted = args[2] === "0" ? "no" : "yes";
        return { ok: true, stdout: "" };
      }
      if (args[0] === "set-sink-mute") return { ok: true, stdout: "" };
      if (args[0] === "set-sink-volume") {
        volPct = Number(String(args[2]).replace("%", "")) || volPct;
        return { ok: true, stdout: "" };
      }
      return { ok: true, stdout: "" };
    };

    const before = await linuxSys.linuxAudioDevices({ run: mockRun });
    expect(before.headset.detected).toBe(true);
    expect(before.headset.label).toBe("Jabra Link 370");
    expect(before.headset.splitRouting).toBe(true);

    const opt = await linuxSys.linuxOptimizeHeadsetAudio({ target: "jabra" }, { run: mockRun });
    expect(opt.ok).toBe(true);
    expect(opt.status).toBe("SUCCESS");
    expect(opt.verifiedSink).toBe(true);
    expect(opt.verifiedSource).toBe(true);
    expect(opt.micUnmuted).toBe(true);
    expect(opt.boostedVolume).toBe(true);
    expect(defaultSink).toContain("Jabra_Link_370");

    // Komenda 0 ms po polsku
    const parsed = parseLocalToolCommand("przełącz dźwięk na jabrę");
    expect(parsed).toEqual({ name: "audio_switch", input: { action: "auto_headset", target: "jabra" } });
  });

  it("3. Sejf Sovereign AES-256-GCM (JVS2) zastępuje basic_text, wiąże z machine-id i wykrywa manipulację", () => {
    const dir = makeTempDir("jarvis-seal-");
    const machineIdPath = path.join(dir, "machine-id");
    fs.writeFileSync(machineIdPath, "11112222333344445555666677778888", "utf8");

    const weakOs = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => "basic_text",
      encryptString: (s: string) => Buffer.from(s, "utf8"),
      decryptString: (b: Buffer) => b.toString("utf8"),
    };

    const vault = safeVaultMod.createSafeStorageVault({
      safeStorage: weakOs,
      storageDir: dir,
      machineIdPath,
    });
    expect(vault.isAvailable()).toBe(true);
    expect(vault.isUsingFallback()).toBe(true);
    expect(vault.getBackendName()).toBe("aes256gcm_sovereign_seal");

    const cipherBuf = vault.encryptString("tajne_haslo_impuls_2026");
    expect(cipherBuf.subarray(0, 4).toString("ascii")).toBe("JVS2");
    expect(cipherBuf.toString("utf8")).not.toContain("tajne_haslo_impuls_2026");
    expect(vault.decryptString(cipherBuf)).toBe("tajne_haslo_impuls_2026");

    // Tamper check
    const tampered = Buffer.from(cipherBuf);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() => vault.decryptString(tampered)).toThrow();

    // Machine binding check
    fs.writeFileSync(machineIdPath, "aaaabbbbccccddddeeeeffff00009999", "utf8");
    const otherMachineVault = safeVaultMod.createSafeStorageVault({
      safeStorage: weakOs,
      storageDir: dir,
      machineIdPath,
    });
    expect(() => otherMachineVault.decryptString(cipherBuf)).toThrow();

    // Wsteczna kompatybilność z natywnym safeStorage (gdy obecny jest silny backend)
    const strongOs = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => "gnome_libsecret",
      encryptString: (s: string) => Buffer.from(`OS:${s}`, "utf8"),
      decryptString: (b: Buffer) => b.toString("utf8").replace(/^OS:/, ""),
    };
    const nativeVault = safeVaultMod.createSafeStorageVault({ safeStorage: strongOs, storageDir: dir });
    expect(nativeVault.isUsingFallback()).toBe(false);
    expect(nativeVault.getBackendName()).toBe("gnome_libsecret");
    expect(nativeVault.decryptString(nativeVault.encryptString("oauth_ok"))).toBe("oauth_ok");
  });

  it("4. Strażnik ~/Pobrane + docBrain.indexSingleFile indeksuje nowy .gcode/.txt i blokuje pliki wrażliwe", async () => {
    const dir = makeTempDir("jarvis-dl-");
    const dbPath = path.join(dir, "fts5.db");
    const watchDir = path.join(dir, "Pobrane");
    fs.mkdirSync(watchDir, { recursive: true });

    const brain = docBrainMod.createDocBrainFts5({ dbPath, roots: [watchDir] });
    const events: Array<{ name: string; category: string; indexed: boolean }> = [];
    const guardian = dlGuardianMod.createDownloadsGuardian({
      watchDirs: [watchDir],
      docBrain: brain,
      debounceMs: 40,
      onEvent: (ev: { name: string; category: string; indexed: boolean }) => events.push(ev),
    });

    guardian.start();
    try {
      const gcodePath = path.join(watchDir, "uchwyt_chiron.gcode");
      fs.writeFileSync(gcodePath, ";FLAVOR:Marlin\n;TIME:4200\nM104 S210\nM140 S60\nG28 ; test homing\n", "utf8");
      // Plik wrażliwy musi być zignorowany
      fs.writeFileSync(path.join(watchDir, ".env"), "TEST_IGNORED=1\n", "utf8");
      fs.writeFileSync(path.join(watchDir, "secret_notes.txt"), "poufne dane\n", "utf8");

      const deadline = Date.now() + 3000;
      while (
        Date.now() < deadline &&
        !events.some((e) => e.name === "uchwyt_chiron.gcode" && e.category === "gcode_3d" && e.indexed)
      ) {
        await new Promise((r) => setTimeout(r, 80));
      }
      expect(events.some((e) => e.name === "uchwyt_chiron.gcode" && e.category === "gcode_3d" && e.indexed)).toBe(true);
      expect(events.some((e) => e.name === ".env")).toBe(false);
      expect(events.some((e) => e.name === "secret_notes.txt")).toBe(false);

      const searchRes = await brain.search("Marlin");
      expect(searchRes.ok).toBe(true);
      expect(searchRes.results.some((r: { title: string }) => r.title === "uchwyt_chiron.gcode")).toBe(true);
    } finally {
      guardian.stop();
    }
  });

  it("5. Instalator BrowserBridge buduje poprawny pakiet ZIP/XPI (PK\\x03\\x04) + kod 6-cyfrowy oraz Tailscale wykrywa CGNAT", () => {
    const outDir = makeTempDir("jarvis-ext-");
    const mockBridge = {
      command: (payload: { action: string }) =>
        payload.action === "pair:start"
          ? { ok: true, code: "482913", expiresAt: Date.now() + 120000, wsUrl: "ws://127.0.0.1:47823" }
          : { ok: false },
    };

    const res = extInstallerMod.prepareAndPairBrowserBridge({
      targetRoot: outDir,
      browserBridge: mockBridge,
    });
    expect(res.ok).toBe(true);
    expect(res.pairingCode).toBe("482913");
    expect(fs.existsSync(path.join(res.unpackedDir, "manifest.json"))).toBe(true);
    const xpiBuf = fs.readFileSync(res.firefoxXpiPath);
    expect(xpiBuf[0]).toBe(0x50); // P
    expect(xpiBuf[1]).toBe(0x4b); // K
    expect(xpiBuf[2]).toBe(0x03);
    expect(xpiBuf[3]).toBe(0x04);

    // Tailscale CGNAT 100.64.0.0/10
    expect(tailscaleMod.isTailscaleCgnatIpv4("100.64.0.1")).toBe(true);
    expect(tailscaleMod.isTailscaleCgnatIpv4("100.127.255.254")).toBe(true);
    expect(tailscaleMod.isTailscaleCgnatIpv4("192.168.1.10")).toBe(false);
    expect(tailscaleMod.isTailscaleCgnatIpv4("100.128.0.1")).toBe(false);
    const tsRes = tailscaleMod.detectTailscaleStatus({
      interfaces: {
        tailscale0: [{ address: "100.88.12.34", family: "IPv4", internal: false }],
      },
      run: () => "",
    });
    expect(tsRes.running).toBe(true);
    expect(tsRes.tailscaleIps).toContain("100.88.12.34");
  });

  it("6. Zmienione pliki src/ są w 100% zgodne z ES2019 i nie zawierają blur GPU", () => {
    const repoRoot = path.resolve(__dirname, "..");
    const targets = [
      "src/lib/transcribe.ts",
      "src/lib/desktopWakeWord.ts",
      "src/components/IntegrationsHub.tsx",
    ];
    for (const rel of targets) {
      const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
      expect(content, rel).not.toMatch(/\(\?<[=!]/);
      expect(content, rel).not.toMatch(/\\p\{/);
      expect(content, rel).not.toMatch(/\.replaceAll\(/);
      expect(content, rel).not.toMatch(/\.at\(/);
      expect(content.toLowerCase(), rel).not.toContain("backdrop-filter");
    }
  });
});
