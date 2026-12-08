// @vitest-environment jsdom
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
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
import { checkForUpdate } from "../src/lib/updater";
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

  it("wykrywa tryb Ubuntu (.deb / AppImage / source), dobiera flagi libfuse2/AppArmor oraz obsługuje fallback dpkg -i i digest API", async () => {
    const dir = makeTempDir("jarvis-ubuntu-fix-");
    expect(
      updaterNative.detectLinuxInstallKind({
        platform: "linux",
        env: { APPIMAGE: "/home/artur/JARVIS.AppImage" },
        execPath: "/tmp/.mount_JARVIS/jarvis",
        isPackaged: true,
        fsMod: { existsSync: () => false },
      }),
    ).toBe("appimage");
    expect(
      updaterNative.detectLinuxInstallKind({
        platform: "linux",
        env: {},
        execPath: "/opt/JARVIS/jarvis",
        isPackaged: true,
        fsMod: { existsSync: () => false },
      }),
    ).toBe("deb");
    expect(
      updaterNative.detectLinuxInstallKind({
        platform: "linux",
        env: {},
        execPath: "/home/artur/Jarvis/node_modules/electron/dist/electron",
        isPackaged: false,
        rootDir: "/home/artur/Jarvis",
        fsMod: { existsSync: () => true },
      }),
    ).toBe("source");

    const launchSpec = updaterNative.buildLinuxAppImageLaunchSpec("/home/artur/Pobrane/JARVIS.AppImage", {
      env: { PATH: "/usr/bin", APPIMAGE: "/old.AppImage", APPDIR: "/tmp/.mount", OWD: "/home/artur", ARGV0: "jarvis" },
      fsMod: {
        existsSync: () => false,
        readFileSync: (p: string) => (String(p).includes("apparmor_restrict_unprivileged_userns") ? "1\n" : "1\n"),
      },
    });
    expect(launchSpec.command).toBe("/home/artur/Pobrane/JARVIS.AppImage");
    expect(launchSpec.args).toContain("--appimage-extract-and-run");
    expect(launchSpec.args).toContain("--no-sandbox");
    expect(launchSpec.args).toContain("--jarvis-relaunch");
    expect(launchSpec.env.APPIMAGE_EXTRACT_AND_RUN).toBe("1");
    expect(launchSpec.env.JARVIS_UPDATING_WAIT_LOCK).toBe("1");
    expect(launchSpec.env.APPIMAGE).toBeUndefined();
    expect(launchSpec.env.APPDIR).toBeUndefined();

    // Paczka .deb: fallback do dpkg -i przy "0 upgraded, 0 newly installed" oraz przy błędzie repozytorium
    const fakeDeb = path.join(dir, "JARVIS.deb");
    const debBuf = Buffer.concat([Buffer.from("!<arch>\n"), Buffer.from("deb-update-test")]);
    fs.writeFileSync(fakeDeb, debBuf);
    const debSha = sha256Hex(debBuf);

    const sameVerExec = vi.fn((_cmd: string, args: string[], _opts: unknown, cb: (err: Error | null, out: string, er: string) => void) => {
      if (args[0] === "apt-get") {
        cb(null, "0 upgraded, 0 newly installed, 0 to remove.", "");
      } else {
        cb(null, "Unpacking jarvis ...", "");
      }
    });
    const sameVerRes = await updaterNative.installDebPackageConfirmed({
      debPath: fakeDeb,
      expectedSha256: debSha,
      confirmedByUser: true,
      platform: "linux",
      execFileFn: sameVerExec,
    });
    expect(sameVerRes.ok).toBe(true);
    expect(sameVerRes.mode).toBe("deb-pkexec-dpkg");
    expect(sameVerExec).toHaveBeenNthCalledWith(2, "pkexec", ["dpkg", "-i", fakeDeb], expect.any(Object), expect.any(Function));

    const brokenPpaExec = vi.fn((_cmd: string, args: string[], _opts: unknown, cb: (err: Error | null, out: string, er: string) => void) => {
      if (args[0] === "apt-get") {
        cb(new Error("apt-get failed"), "", "E: The repository does not have a Release file");
      } else {
        cb(null, "Setting up jarvis ...", "");
      }
    });
    const brokenPpaRes = await updaterNative.installDebPackageConfirmed({
      debPath: fakeDeb,
      expectedSha256: debSha,
      confirmedByUser: true,
      platform: "linux",
      execFileFn: brokenPpaExec,
    });
    expect(brokenPpaRes.ok).toBe(true);
    expect(brokenPpaRes.mode).toBe("deb-pkexec-dpkg");

    const cancelExec = vi.fn((_cmd: string, _args: string[], _opts: unknown, cb: (err: Error & { code?: number }, out: string, er: string) => void) => {
      const e = new Error("Dismissed") as Error & { code?: number };
      e.code = 126;
      cb(e, "", "Request dismissed");
    });
    const cancelRes = await updaterNative.installDebPackageConfirmed({
      debPath: fakeDeb,
      expectedSha256: debSha,
      confirmedByUser: true,
      platform: "linux",
      execFileFn: cancelExec,
    });
    expect(cancelRes.ok).toBe(false);
    expect(cancelRes.cancelledByUser).toBe(true);
    expect(cancelExec).toHaveBeenCalledTimes(1);

    // Fallback sumy SHA256 z GitHub Release API assets[].digest gdy linux.json zwraca 404
    const apiSrv = http.createServer((req, res) => {
      if (String(req.url || "").includes("linux.json")) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ assets: [{ name: "JARVIS.deb", digest: `sha256:${debSha}` }] }));
    });
    await new Promise<void>((r) => apiSrv.listen(0, "127.0.0.1", r));
    try {
      const addr = apiSrv.address() as { port: number };
      const fallbackDigest = await updaterNative.resolveManifestSha256ForAsset(
        "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.deb",
        {
          requestFn: (u: string, _opts: unknown, cb: (r: http.IncomingMessage) => void) => {
            const p = new URL(u).pathname;
            return http.get({ host: "127.0.0.1", port: addr.port, path: p }, cb);
          },
        },
      );
      expect(fallbackDigest).toBe(debSha);
    } finally {
      apiSrv.close();
    }

    // Frontend checkForUpdate + applyStagedUpdateNow na systemowej instalacji .deb wybiera JARVIS.deb + debSha256
    const appSha = "a".repeat(64);
    const installDebSpy = vi.fn(async () => ({ ok: true, mode: "deb-pkexec", restarting: true }));
    const downloadSpy = vi.fn(async () => ({
      ok: true,
      filePath: "/home/artur/Downloads/JARVIS.deb",
      filename: "JARVIS.deb",
      bytes: 98_000_000,
      sha256: debSha,
      verifiedSha256: true,
    }));
    (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
      platform: "linux",
      linuxInstallKind: "deb",
      downloadUpdate: downloadSpy,
      installDebUpdate: installDebSpy,
      fetchReleaseJson: vi.fn(async () => ({
        ok: true,
        data: { iso: "2099-05-01T10:00:00Z", sha256: appSha, debSha256: debSha },
      })),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            tag_name: "latest",
            assets: [
              { name: "JARVIS.AppImage", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.AppImage", size: 150_000 },
              { name: "JARVIS.deb", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.deb", size: 98_000 },
              { name: "linux.json", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/linux.json" },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const upd = await checkForUpdate({ force: true });
    expect("error" in upd).toBe(false);
    if (!("error" in upd)) {
      expect(upd.url).toMatch(/JARVIS\.deb$/);
      expect(upd.sha256).toBe(debSha);
    }
    store.setSettings({ autoUpdateMode: "stage" });
    const stagedDeb = await runAutoUpdateCycle({ manual: true, force: true });
    expect(stagedDeb.phase).toBe("staged");
    expect(downloadSpy).toHaveBeenCalledWith({
      url: "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.deb",
      expectedSha256: debSha,
    });
    const appliedDeb = await applyStagedUpdateNow();
    expect(appliedDeb.ok).toBe(true);
    expect(installDebSpy).toHaveBeenCalledWith({
      filePath: "/home/artur/Downloads/JARVIS.deb",
      confirmedByUser: true,
      restartNow: true,
    });
  });
});
