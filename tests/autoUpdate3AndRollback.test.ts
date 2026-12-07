// @vitest-environment jsdom
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Capacitor } from "@capacitor/core";
import {
  __resetAutoUpdaterForTests,
  applyStagedUpdateNow,
  getAutoUpdaterState,
  runAutoUpdateCycle,
} from "../src/lib/autoUpdater";
import {
  checkLiveUpdate,
  rollbackLiveUpdateToBuiltin,
} from "../src/lib/liveUpdate";
import { store } from "../src/lib/store";
import { CapacitorUpdater } from "@capgo/capacitor-updater";

const require = createRequire(import.meta.url);
const updaterNative = require("../electron/updater-native.cjs");

vi.mock("@capgo/capacitor-updater", () => ({
  CapacitorUpdater: {
    download: vi.fn(async () => ({ id: "ota-v2" })),
    set: vi.fn(async () => {}),
    notifyAppReady: vi.fn(async () => {}),
    reset: vi.fn(async () => {}),
  },
}));

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeFakeElf(fillByte: number, size = 70_000): Buffer {
  const buf = Buffer.alloc(size, fillByte);
  buf[0] = 0x7f;
  buf[1] = 0x45; // E
  buf[2] = 0x4c; // L
  buf[3] = 0x46; // F
  return buf;
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

describe("Auto Update 3.0 (SHA-256, TOCTOU, tryb stage, .deb pkexec, atomowy AppImage + Rollback OTA)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("__APP_BUILD__", "2026-12-06 10:00");
    __resetAutoUpdaterForTests();
    store.setSettings({ autoUpdate: true, autoUpdateMode: "auto" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
    while (tempDirs.length) {
      const d = tempDirs.pop();
      if (d) fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("[REAL RUNTIME FS] weryfikuje SHA-256, atomowo podmienia AppImage, przywraca kopię .bak i blokuje niepotwierdzoną/zmodyfikowaną paczkę .deb", async () => {
    const dir = makeTempDir("jarvis-updater3-");
    const targetAppImage = path.join(dir, "JARVIS.AppImage");
    const stagedAppImage = path.join(dir, "JARVIS-new.AppImage");
    const v1Bytes = makeFakeElf(0x11);
    const v2Bytes = makeFakeElf(0x22);
    const v1Hash = sha256Hex(v1Bytes);
    const v2Hash = sha256Hex(v2Bytes);

    fs.writeFileSync(targetAppImage, v1Bytes);
    fs.writeFileSync(stagedAppImage, v2Bytes);

    // 1) verifyFileSha256 przepuszcza zgodny hash i odrzuca zły hash
    expect(updaterNative.verifyFileSha256(stagedAppImage, v2Hash)).toBe(true);
    expect(updaterNative.verifyFileSha256(stagedAppImage, "f".repeat(64))).toBe(false);

    // 2) Odrzucenie nie-ELF pliku AppImage
    const invalidElf = path.join(dir, "bad.AppImage");
    fs.writeFileSync(invalidElf, Buffer.from("not-an-elf-binary"));
    const rejElf = updaterNative.installAppImageInPlace({
      downloadedPath: invalidElf,
      targetAppImagePath: targetAppImage,
      platform: "linux",
    });
    expect(rejElf.ok).toBe(false);

    // 3) Atomowa podmiana + zapis kopii .AppImage.bak + rollback
    const replaced = updaterNative.installAppImageInPlace({
      downloadedPath: stagedAppImage,
      expectedSha256: v2Hash,
      targetAppImagePath: targetAppImage,
      platform: "linux",
    });
    expect(replaced.ok).toBe(true);
    expect(replaced.backupPath).toBe(`${targetAppImage}.bak`);
    expect(sha256Hex(fs.readFileSync(targetAppImage))).toBe(v2Hash);
    expect(sha256Hex(fs.readFileSync(replaced.backupPath))).toBe(v1Hash);

    const rbInfo = updaterNative.getAppImageRollbackInfo({
      targetAppImagePath: targetAppImage,
      platform: "linux",
    });
    expect(rbInfo.available).toBe(true);
    expect(rbInfo.backupPath).toBe(`${targetAppImage}.bak`);

    const rolled = updaterNative.rollbackAppImageInPlace({
      targetAppImagePath: targetAppImage,
      platform: "linux",
    });
    expect(rolled.ok).toBe(true);
    expect(sha256Hex(fs.readFileSync(targetAppImage))).toBe(v1Hash);

    // 4) Paczka .deb: bez confirmedByUser === true i bez ważnego SHA-256 / !<arch>\n nigdy nie uruchamia pkexec
    const fakeDeb = path.join(dir, "JARVIS.deb");
    const debBuf = Buffer.concat([Buffer.from("!<arch>\n"), Buffer.from("debian-binary-payload")]);
    fs.writeFileSync(fakeDeb, debBuf);
    const debHash = sha256Hex(debBuf);
    const execMock = vi.fn((_cmd: string, _args: string[], _opts: unknown, cb: (err: null, out: string, er: string) => void) => cb(null, "installed", ""));

    const unconfirmed = await updaterNative.installDebPackageConfirmed({
      debPath: fakeDeb,
      expectedSha256: debHash,
      confirmedByUser: false,
      platform: "linux",
      execFileFn: execMock,
    });
    expect(unconfirmed.ok).toBe(false);
    expect(execMock).not.toHaveBeenCalled();

    const toctouFail = await updaterNative.installDebPackageConfirmed({
      debPath: fakeDeb,
      expectedSha256: "0".repeat(64),
      confirmedByUser: true,
      platform: "linux",
      execFileFn: execMock,
    });
    expect(toctouFail.ok).toBe(false);
    expect(execMock).not.toHaveBeenCalled();

    const confirmed = await updaterNative.installDebPackageConfirmed({
      debPath: fakeDeb,
      expectedSha256: debHash,
      confirmedByUser: true,
      platform: "linux",
      execFileFn: execMock,
    });
    expect(confirmed.ok).toBe(true);
    expect(confirmed.mode).toBe("deb-pkexec");
    expect(execMock).toHaveBeenCalledWith(
      "pkexec",
      ["apt-get", "install", "-y", fakeDeb],
      expect.any(Object),
      expect.any(Function),
    );
  });

  it("obsługuje tryb stage w tle, wykrycie requiresFullApk (minNativeBuild) oraz rollback OTA Androida", async () => {
    const sha = "c".repeat(64);
    const applySpy = vi.fn(async () => ({ ok: true, mode: "appimage-inplace" }));

    (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
      platform: "linux",
      downloadUpdate: vi.fn(async () => ({
        ok: true,
        filePath: "/tmp/JARVIS-stage.AppImage",
        filename: "JARVIS.AppImage",
        bytes: 123456,
        sha256: sha,
        verifiedSha256: true,
        executableSet: true,
      })),
      fetchReleaseJson: vi.fn(async () => ({
        ok: true,
        data: { iso: "2099-03-01T10:00:00Z", sha256: sha },
      })),
      applyDesktopUpdate: applySpy,
      getUpdateRollbackInfo: vi.fn(async () => ({ available: true })),
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        const sUrl = String(url);
        if (sUrl.includes("linux.json")) {
          return new Response(
            JSON.stringify({ iso: "2099-03-01T10:00:00Z", sha256: sha }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            tag_name: "latest",
            assets: [
              { name: "JARVIS.AppImage", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.AppImage", size: 123456 },
              { name: "linux.json", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/linux.json" },
            ],
          }),
          { status: 200 },
        );
      }),
    );

    // W trybie "stage" Auto-Updater pobiera i weryfikuje paczkę, ale wstrzymuje instalację do kliknięcia użytkownika
    store.setSettings({ autoUpdateMode: "stage" });
    const stagedState = await runAutoUpdateCycle({ manual: true, force: true });
    expect(stagedState.phase).toBe("staged");
    expect(stagedState.verifiedSha256).toBe(true);
    expect(stagedState.stagedFilePath).toBe("/tmp/JARVIS-stage.AppImage");
    expect(applySpy).not.toHaveBeenCalled();

    const applied = await applyStagedUpdateNow();
    expect(applied.ok).toBe(true);
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(getAutoUpdaterState().phase).toBe("applied");

    // Android OTA: requiresFullApk gdy minNativeBuild jest nowszy od __APP_BUILD__ + Rollback OTA
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            version: "2099-03-02 12:00",
            iso: "2099-03-02T12:00:00Z",
            minNativeBuild: "2099-03-01 00:00",
            url: "https://github.com/Talent620/Jarvis/releases/download/latest/web-bundle.zip",
          }),
          { status: 200 },
        ),
      ),
    );
    const liveCheck = await checkLiveUpdate();
    expect(liveCheck.available).toBe(false);
    expect(liveCheck.requiresFullApk).toBe(true);

    const otaRb = await rollbackLiveUpdateToBuiltin();
    expect(otaRb.ok).toBe(true);
    expect(CapacitorUpdater.reset).toHaveBeenCalledTimes(1);
  });
});
