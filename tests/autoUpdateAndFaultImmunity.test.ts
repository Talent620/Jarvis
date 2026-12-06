// @vitest-environment jsdom
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Capacitor } from "@capacitor/core";

import { checkForUpdate } from "../src/lib/updater";
import { applyLiveUpdate, notifyLiveUpdateReady } from "../src/lib/liveUpdate";
import {
  __resetAutoUpdaterForTests,
  isJarvisIdleForUpdate,
  runAutoUpdateCycle,
  setUpdateActivityBusy,
} from "../src/lib/autoUpdater";
import { readResilientJson, store } from "../src/lib/store";
import {
  isBenignRuntimeError,
  isStaleChunkError,
  lazyWithRetry,
  recoverFromStaleChunk,
} from "../src/lib/faultShield";
import { diagnoseError } from "../src/lib/errorDoctor";

const require = createRequire(import.meta.url);
const updaterNative = require("../electron/updater-native.cjs");

vi.mock("@capgo/capacitor-updater", () => ({
  CapacitorUpdater: {
    download: vi.fn(async () => ({ id: "bundle-v1" })),
    set: vi.fn(async () => {}),
    notifyAppReady: vi.fn(async () => {}),
  },
}));

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("Auto-Updater (ETag 304, rate-limit cache, OTA anti-brick, TOCTOU, AppImage swap)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("__APP_BUILD__", "2026-12-06 10:00");
    __resetAutoUpdaterForTests();
    store.setSettings({ autoUpdate: true, autoUpdateMode: "auto" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
    while (tempDirs.length) {
      const d = tempDirs.pop();
      if (d) fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("używa cache ETag (304 Not Modified) oraz bezpiecznego fallbacku przy limicie GitHub 403", async () => {
    (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = { platform: "linux" };
    let callCount = 0;
    const seenIfNoneMatch: Array<string | null> = [];

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const sUrl = String(url);
      if (sUrl.includes("linux.json")) {
        return new Response(JSON.stringify({ iso: "2099-02-01T12:00:00Z", sha256: "a".repeat(64) }), { status: 200 });
      }
      callCount++;
      const headers = new Headers(init?.headers);
      seenIfNoneMatch.push(headers.get("If-None-Match"));
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            tag_name: "latest",
            assets: [
              { name: "JARVIS.AppImage", browser_download_url: "https://example.test/JARVIS.AppImage", size: 5000 },
              { name: "linux.json", browser_download_url: "https://example.test/linux.json" },
            ],
          }),
          { status: 200, headers: { etag: 'W/"etag-v1"' } },
        );
      }
      if (callCount === 2) {
        return new Response(null, { status: 304 });
      }
      return new Response(JSON.stringify({ message: "API rate limit exceeded" }), { status: 403 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const first = await checkForUpdate();
    expect("error" in first).toBe(false);
    if (!("error" in first)) {
      expect(first.newer).toBe(true);
      expect(first.sha256).toBe("a".repeat(64));
    }

    const second = await checkForUpdate();
    expect("error" in second).toBe(false);
    expect(seenIfNoneMatch[1]).toBe('W/"etag-v1"');

    const third = await checkForUpdate();
    expect("error" in third).toBe(false);
    if (!("error" in third)) {
      expect(third.latest).toBe("2099-02-01 12:00");
    }
  });

  it("odczytuje manifest na Capacitor native bez fałszywej blokady CORS", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const sUrl = String(url);
      if (sUrl.includes("bundle.json")) {
        return new Response(JSON.stringify({ iso: "2099-03-01T10:00:00Z", apkSha256: "b".repeat(64) }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          assets: [
            { name: "jarvis-apex-v4.apk", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/jarvis-apex-v4.apk", size: 6000 },
            { name: "bundle.json", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/latest/bundle.json" },
          ],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await checkForUpdate();
    expect("error" in res).toBe(false);
    if (!("error" in res)) {
      expect(res.platform).toBe("android");
      expect(res.verifiedBuild).toBe(true);
      expect(res.sha256).toBe("b".repeat(64));
    }
  });

  it("blokuje powtórne auto-wgrywanie wycofanej przez anti-brick wersji OTA", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    localStorage.setItem("jarvis.ota.pendingVersion", "2099-01-01 00:00");
    await notifyLiveUpdateReady();
    // `__APP_BUILD__` różni się od pendingVersion → wersja zapisana jako failedVersion
    expect(localStorage.getItem("jarvis.ota.failedVersion")).toBe("2099-01-01 00:00");

    const blocked = await applyLiveUpdate({
      version: "2099-01-01 00:00",
      iso: "2099-01-01T00:00:00Z",
      url: "https://github.com/Talent620/Jarvis/releases/download/latest/web-bundle.zip",
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/wycofan/i);
  });

  it("updater-native.cjs rozwiązuje SHA256 z manifestu, wykrywa manipulację TOCTOU i atomowo podmienia ELF AppImage z backupem .bak", async () => {
    const tmp = makeTempDir("jarvis-appimage-swap-");
    const elfBody = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(70_000, 0xab)]);
    const expectedSha = crypto.createHash("sha256").update(elfBody).digest("hex");

    const dlPath = path.join(tmp, "dl-JARVIS.AppImage");
    const activeAppImage = path.join(tmp, "JARVIS.AppImage");
    fs.writeFileSync(dlPath, elfBody);
    fs.writeFileSync(activeAppImage, Buffer.from("OLD_APPIMAGE_DATA"));

    // 1. Weryfikacja SHA256 + detekcja modyfikacji TOCTOU
    expect(updaterNative.verifyFileSha256(dlPath, expectedSha)).toBe(true);
    expect(updaterNative.verifyFileSha256(dlPath, "c".repeat(64))).toBe(false);

    // 2. Atomowa podmiana AppImage w miejscu tworzy .bak i ustawia +x
    const swapped = updaterNative.installAppImageInPlace({
      downloadedPath: dlPath,
      expectedSha256: expectedSha,
      targetAppImagePath: activeAppImage,
      platform: "linux",
    });
    expect(swapped.ok).toBe(true);
    expect(fs.readFileSync(activeAppImage).equals(elfBody)).toBe(true);
    expect(fs.readFileSync(`${activeAppImage}.bak`).toString("utf8")).toBe("OLD_APPIMAGE_DATA");

    // 3. Odrzuca plik bez nagłówka ELF (np. strona HTML błędu)
    const htmlFake = path.join(tmp, "fake.AppImage");
    const htmlBuf = Buffer.concat([Buffer.from("<html>error</html>"), Buffer.alloc(70_000, 0x20)]);
    const htmlSha = crypto.createHash("sha256").update(htmlBuf).digest("hex");
    fs.writeFileSync(htmlFake, htmlBuf);
    const badSwap = updaterNative.installAppImageInPlace({
      downloadedPath: htmlFake,
      expectedSha256: htmlSha,
      targetAppImagePath: activeAppImage,
      platform: "linux",
    });
    expect(badSwap.ok).toBe(false);
    expect(badSwap.error).toMatch(/ELF/i);

    // 4. resolveManifestSha256ForAsset przez lokalny serwer testowy (via mock requestFn)
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ sha256: expectedSha }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    try {
      const addr = srv.address() as { port: number };
      const resolved = await updaterNative.resolveManifestSha256ForAsset(
        "https://github.com/Talent620/Jarvis/releases/download/latest/JARVIS.AppImage",
        {
          requestFn: (_u: string, _opts: http.RequestOptions, cb: (r: http.IncomingMessage) => void) =>
            http.get({ host: "127.0.0.1", port: addr.port, path: "/linux.json" }, cb),
        },
      );
      expect(resolved).toBe(expectedSha);
    } finally {
      srv.close();
    }
  });

  it("koordynator autoUpdater wstrzymuje wdrożenie w trakcie aktywności, a na Desktopie pobiera i podmienia AppImage w tle", async () => {
    expect(isJarvisIdleForUpdate()).toBe(true);
    setUpdateActivityBusy("live-overlay", true);
    expect(isJarvisIdleForUpdate()).toBe(false);
    setUpdateActivityBusy("live-overlay", false);
    expect(isJarvisIdleForUpdate()).toBe(true);

    const downloadUpdateMock = vi.fn(async () => ({
      ok: true,
      filePath: "/home/user/Downloads/JARVIS.AppImage",
      filename: "JARVIS.AppImage",
      bytes: 70_000,
      sha256: "d".repeat(64),
      verifiedSha256: true,
      executableSet: true,
      canInPlaceAppImage: true,
    }));
    const applyDesktopUpdateMock = vi.fn(async () => ({
      ok: true,
      mode: "appimage-inplace",
      updatedPath: "/home/user/Apps/JARVIS.AppImage",
      restarting: false,
    }));

    (window as unknown as { jarvisDesktop: unknown }).jarvisDesktop = {
      platform: "linux",
      downloadUpdate: downloadUpdateMock,
      applyDesktopUpdate: applyDesktopUpdateMock,
    };

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes("linux.json")) return new Response(JSON.stringify({ iso: "2099-04-01T12:00:00Z", sha256: "d".repeat(64) }));
      return new Response(
        JSON.stringify({
          assets: [
            { name: "JARVIS.AppImage", browser_download_url: "https://example.test/JARVIS.AppImage", size: 70_000 },
            { name: "linux.json", browser_download_url: "https://example.test/linux.json" },
          ],
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    // Wyłączone autoUpdate + !manual → brak zapytań sieciowych
    store.setSettings({ autoUpdate: false });
    await runAutoUpdateCycle({ manual: false });
    expect(fetchMock).not.toHaveBeenCalled();

    // Włączone autoUpdate → pobiera i atomowo podmienia w tle
    store.setSettings({ autoUpdate: true, autoUpdateMode: "auto" });
    const st = await runAutoUpdateCycle();
    expect(downloadUpdateMock).toHaveBeenCalledTimes(1);
    expect(applyDesktopUpdateMock).toHaveBeenCalledWith({
      filePath: "/home/user/Downloads/JARVIS.AppImage",
      restartNow: false,
    });
    expect(st.phase).toBe("staged");
    expect(st.inPlaceAppImageUpdated).toBe(true);
  });
});

describe("Multi-layer Fault Immunity (Store .bak, Quota recovery, faultShield, ErrorDoctor, ES2019)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("readResilientJson izoluje uszkodzony JSON do .corrupt i odzyskuje ustawienia z .bak", () => {
    localStorage.setItem("jarvis.settings.v2.bak", JSON.stringify({ userName: "Marek", theme: "gold" }));
    localStorage.setItem("jarvis.settings.v2", "{broken json");
    const recovered = readResilientJson("jarvis.settings.v2", { userName: "Sir", theme: "default" });
    expect(recovered.userName).toBe("Marek");
    expect(recovered.theme).toBe("gold");
    expect(localStorage.getItem("jarvis.settings.v2.corrupt")).toBe("{broken json");

    // Również tablice / prymitywy JSON są traktowane jako uszkodzone
    localStorage.setItem("jarvis.settings.v2", "12345");
    const recoveredArr = readResilientJson("jarvis.settings.v2", { userName: "Sir", theme: "default" });
    expect(recoveredArr.userName).toBe("Marek");
  });

  it("Store zwalnia ulotny cache przy QuotaExceededError i wspiera flushNow()", async () => {
    localStorage.setItem("jarvis.update.releaseCache.v1", "X".repeat(2000));
    const origSetItem = Storage.prototype.setItem;
    let thrownOnce = false;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === "jarvis.settings.v2" && !thrownOnce) {
        thrownOnce = true;
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      return origSetItem.call(this, k, v);
    });

    store.setSettings({ userName: "Odzyskany" });
    expect(thrownOnce).toBe(true);
    expect(localStorage.getItem("jarvis.update.releaseCache.v1")).toBeNull();
    await expect(store.flushNow()).resolves.toBeUndefined();
  });

  it("faultShield odfiltrowuje szum AbortError/ResizeObserver, wykrywa stale chunki z blokadą pętli 45s oraz ponawia lazyWithRetry", async () => {
    const abortErr = new DOMException("The user aborted a request", "AbortError");
    expect(isBenignRuntimeError(abortErr)).toBe(true);
    expect(isBenignRuntimeError(new Error("ResizeObserver loop limit exceeded"))).toBe(true);
    expect(isBenignRuntimeError(new TypeError("Cannot read property x of undefined"))).toBe(false);

    const chunkErr = new TypeError("Failed to fetch dynamically imported module: https://app/assets/x.js");
    expect(isStaleChunkError(chunkErr)).toBe(true);

    const reload = vi.fn();
    expect(await recoverFromStaleChunk(chunkErr, { reload, now: 100_000 })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // W ciągu 45 s druga próba nie robi pętli przeładowań
    expect(await recoverFromStaleChunk(chunkErr, { reload, now: 110_000 })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    let tries = 0;
    const FakeComp = () => null;
    const Lazy = lazyWithRetry(async () => {
      tries++;
      if (tries < 3) throw new Error("temporary glitch");
      return { default: FakeComp };
    });
    const mod = await (Lazy as unknown as { _payload: { _result: () => Promise<unknown> }; _init: (p: unknown) => Promise<{ default: unknown }> })._payload._result();
    expect(tries).toBe(3);
    expect((mod as { default: unknown }).default).toBe(FakeComp);

    expect(diagnoseError(chunkErr).code).toBe("stale_chunk_or_update");
    expect(diagnoseError("Połączenie z http://127.0.0.1:3230 nie odpowiada (ECONNREFUSED)").code).toBe("live_voice_unreachable");
  });

  it("wszystkie nowe i zmodyfikowane pliki src/ są wolne od lookbehind oraz \\p{...} (Chrome 79 / ES2019)", () => {
    for (const rel of [
      "src/lib/autoUpdater.ts",
      "src/lib/faultShield.ts",
      "src/lib/updater.ts",
      "src/lib/liveUpdate.ts",
      "src/lib/store.ts",
      "src/components/UpdateModal.tsx",
    ]) {
      const code = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      expect(code).not.toMatch(/\(\?<[=!]/);
      expect(code).not.toMatch(/\\p\{/);
    }
  });
});
