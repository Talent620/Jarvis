import nodeCrypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectSafePersonalKeysFromEnv,
  deriveSeedKey,
  encryptPersonalSeed,
} from "../scripts/build-personal-android-apk.mjs";
import { LIVE_VOICE_CORE_TOOLS } from "../src/lib/liveVoice";
import { riskOf } from "../src/lib/permissions";

const ROOT = path.resolve(__dirname, "..");

function readRel(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

describe("JARVIS 7.0 — Sovereign Android APK Upgrade", () => {
  it("1. encryptPersonalSeed używa AES-256-GCM (JVS1 + 12B IV + ciphertext + 16B tag) zgodnego z Java", () => {
    const sample = { v: 1, keys: { cohere: "demo_cohere_0000" }, nvidiaKeys: ["demo_nv_1", "demo_nv_2"] };
    const { saltHex, buffer } = encryptPersonalSeed(sample, "net.serwer256.jarvis");
    expect(buffer.subarray(0, 4).toString("ascii")).toBe("JVS1");
    expect(saltHex.length).toBe(64);

    // Symulacja dokładnej ścieżki odszyfrowywania z SystemActionsPlugin.java
    const key = deriveSeedKey("net.serwer256.jarvis", saltHex);
    const iv = buffer.subarray(4, 16);
    const tag = buffer.subarray(buffer.length - 16);
    const ct = buffer.subarray(16, buffer.length - 16);
    const decipher = nodeCrypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decoded = JSON.parse(Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8"));
    expect(decoded.keys.cohere).toBe("demo_cohere_0000");
    expect(decoded.nvidiaKeys).toEqual(["demo_nv_1", "demo_nv_2"]);
  });

  it("2. collectSafePersonalKeysFromEnv wybiera aktywne darmowe klucze i omija puste/kwarantannę", () => {
    const fakeEnv = [
      "NVIDIA_API_KEYS=slot_one,slot_two",
      "NVIDIA_API_KEY=slot_one",
      "COHERE_API_KEY=coh_demo_value",
      "XAI_API_KEY=xai_quarantined_demo",
      "CEREBRAS_API_KEY=",
    ].join("\n");
    const parsed = collectSafePersonalKeysFromEnv(fakeEnv);
    expect(parsed.nvidiaKeys).toEqual(["slot_one", "slot_two"]);
    expect(parsed.keys.nvidia).toBe("slot_one\nslot_two");
    expect(parsed.keys.cohere).toBe("coh_demo_value");
    expect(parsed.keys.xai).toBeUndefined();
    expect(parsed.keys.cerebras).toBeUndefined();

    const parsedAll = collectSafePersonalKeysFromEnv(fakeEnv, { allKeys: true });
    expect(parsedAll.keys.xai).toBe("xai_quarantined_demo");
  });

  it("3. electronBridge.ts obsługuje natywny transport CapacitorHttp na Android APK (zero CORS)", () => {
    const src = readRel("src/lib/providers/electronBridge.ts");
    expect(src).toContain("CapacitorHttp");
    expect(src).toContain("isNativeAndroidRuntime");
    expect(src).toContain("capacitorJsonPost");
    expect(src).toContain("CLOUD_BRIDGE_HOST_RE");
  });

  it("4. SystemActionsPlugin.java implementuje seed AES-256-GCM, telemetrię, listę apek, schowek RiskGuard i szybkie panele", () => {
    const java = readRel("android/app/src/main/java/net/serwer256/jarvis/SystemActionsPlugin.java");
    expect(java).toContain("public void readPersonalSeed");
    expect(java).toContain("AES/GCM/NoPadding");
    expect(java).toContain("public void getDeviceTelemetry");
    expect(java).toContain("public void listInstalledApps");
    expect(java).toContain("public void readClipboard");
    expect(java).toContain("public void writeClipboard");
    expect(java).toContain("public void openQuickSettings");
    expect(java).toContain("RiskGuard: ukryto potencjalny klucz API");
  });

  it("5. .gitignore blokuje commitowanie seeda, soli i plików APK", () => {
    const gi = readRel(".gitignore");
    expect(gi).toContain("*.apk");
    expect(gi).toContain("android/app/src/main/assets/jarvis-personal-seed.dat");
    expect(gi).toContain("android/app/src/main/assets/jarvis-seed.salt");
  });

  it("6. Nowe narzędzia mobilne są w tools.ts i permissions.ts, a CORE <= 62", () => {
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
    expect(riskOf("android_device_telemetry")).toBe("read");
    expect(riskOf("android_list_apps")).toBe("read");
    expect(riskOf("android_clipboard")).toBe("write");
    expect(riskOf("android_quick_settings")).toBe("write");
    const toolsSrc = readRel("src/lib/tools.ts");
    expect(toolsSrc).toContain('name: "android_device_telemetry"');
    expect(toolsSrc).toContain('name: "android_list_apps"');
    expect(toolsSrc).toContain('name: "android_clipboard"');
    expect(toolsSrc).toContain('name: "android_quick_settings"');
  });

  it("7. autoBootConnect.ts wywołuje saReadPersonalSeed i startBackgroundWake na Androidzie", () => {
    const abc = readRel("src/lib/autoBootConnect.ts");
    expect(abc).toContain("saReadPersonalSeed");
    expect(abc).toContain("startBackgroundWake");
  });

  it("8. Kontrakt ES2019 safe dla zmodyfikowanych plików w src/", () => {
    for (const rel of ["src/lib/providers/electronBridge.ts", "src/lib/systemActions.ts", "src/lib/autoBootConnect.ts"]) {
      const txt = readRel(rel);
      expect(txt, rel).not.toMatch(/\(\?<=|\(\?<!/);
      expect(txt, rel).not.toMatch(/\\p\{/);
      expect(txt, rel).not.toContain(".replaceAll(");
    }
  });
});
