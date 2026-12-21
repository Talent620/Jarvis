import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(__dirname, "..");

describe("JARVIS 7.0 — Nadzorowane poprawki z audytu agy CLI (Gemini 4 Neon)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as any).window?.jarvisDesktop;
  });

  it("1. geminiSpeak używa Electron Main Bridge i NIE wysyła uchwytu sejfu __jarvis_main_vault__ w nagłówku x-goog-api-key", async () => {
    const cloudLlmRequest = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { "content-type": "application/json" },
      bodyText: JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: "audio/L16;rate=24000",
                    data: btoa("\x00\x00\x00\x00"),
                  },
                },
              ],
            },
          },
        ],
      }),
    });

    const origWindow = (globalThis as any).window;
    const mockWindow = origWindow || {};
    mockWindow.jarvisDesktop = { cloudLlmRequest };
    (globalThis as any).window = mockWindow;

    const { store } = await import("../src/lib/store");
    const prevKey = store.settings.keys.gemini;
    const prevProxy = store.settings.proxyUrl;
    store.setSettings({
      keys: { ...store.settings.keys, gemini: "__jarvis_main_vault__:gemini:0" },
      proxyUrl: "",
    });

    const origAudio = (globalThis as any).Audio;
    (globalThis as any).Audio = class MockAudio {
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      playbackRate = 1;
      duration = 0.2;
      paused = false;
      ended = false;
      play() {
        queueMicrotask(() => this.onended?.());
        return Promise.resolve();
      }
      pause() {}
    };

    try {
      const { geminiSpeak } = await import("../src/lib/voice");
      const ok = await geminiSpeak("Test głosu z sejfu.", "Charon");
      expect(ok).toBe(true);
      expect(cloudLlmRequest).toHaveBeenCalledTimes(1);
      const reqArg = cloudLlmRequest.mock.calls[0][0];
      expect(reqArg.url).toContain("gemini-2.5-flash-preview-tts:generateContent");
      expect(reqArg.vaultHandle).toBe("__jarvis_main_vault__:gemini:0");
      expect(reqArg.headers["x-goog-api-key"]).toBeUndefined();
    } finally {
      store.setSettings({
        keys: { ...store.settings.keys, gemini: prevKey },
        proxyUrl: prevProxy,
      });
      (globalThis as any).Audio = origAudio;
      delete mockWindow.jarvisDesktop;
    }
  });

  it("2. transcribeAudio respektuje onDeviceOnly i NIE wysyła audio do chmury Groq/NVIDIA/Gemini", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { store } = await import("../src/lib/store");
    const prevOnDevice = store.settings.onDeviceOnly;
    const prevLocalStt = store.settings.localStt;
    const prevKeys = { ...store.settings.keys };
    store.setSettings({
      onDeviceOnly: true,
      localStt: false,
      keys: {
        ...store.settings.keys,
        groq: "gsk_fake_test_key_1234567890",
        nvidia: "nvapi-fake-test-key-1234567890",
        gemini: "AIzaFakeTestKey123456789012345",
      },
    });

    try {
      const { transcribeAudio } = await import("../src/lib/transcribe");
      const blob = new Blob([new Uint8Array(1024)], { type: "audio/webm" });
      const res = await transcribeAudio(blob, "pl");
      expect("error" in res).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      store.setSettings({
        onDeviceOnly: prevOnDevice,
        localStt: prevLocalStt,
        keys: prevKeys,
      });
    }
  });

  it("3. reportOutcome w AutoCore nie ignoruje dostawcy xai (używa PROFILES zamiast ręcznej listy)", async () => {
    const gatewaySrc = fs.readFileSync(path.join(ROOT, "src/lib/autocore/gateway.ts"), "utf8");
    expect(gatewaySrc).toContain("hasOwnProperty.call(PROFILES, provider)");
    expect(gatewaySrc).not.toContain('const known: ProviderId[] = ["modal"');

    const { reportOutcome } = await import("../src/lib/autocore/gateway");
    const { keyUsable } = await import("../src/lib/autocore/health");
    const fakeKey = "xai-test-key-quarantine-401-9999";
    reportOutcome("xai", "grok-3-mini", fakeKey, false, {
      error: Object.assign(new Error("Unauthorized"), { status: 401 }),
    });
    expect(keyUsable("xai", fakeKey)).toBe(false);
  });

  it("4. bridgeStreamPost fallback do bridgeJsonPost używa bezpiecznego timeoutu >= 30000 ms", () => {
    const src = fs.readFileSync(path.join(ROOT, "src/lib/providers/electronBridge.ts"), "utf8");
    expect(src).toContain("Math.max(30000, params.idleTimeoutMs || 0, params.connectTimeoutMs || 0)");
  });

  it("5. beginVadSttFallback zabezpiecza przed duplikacją vadProcessor / vadStream", () => {
    const src = fs.readFileSync(path.join(ROOT, "src/lib/desktopWakeWord.ts"), "utf8");
    expect(src).toContain("if (!state.enabled || vadStarting || vadTimer || vadProcessor || vadStream) return;");
  });

  it("6. scripts/ubuntu-jarvis-launcher.sh chroni przed martwym IPv6 i ogranicza LIBVA i965 do starych Intel GPU", () => {
    const launcher = fs.readFileSync(path.join(ROOT, "scripts/ubuntu-jarvis-launcher.sh"), "utf8");
    expect(launcher).toContain("--dns-result-order=ipv4first --no-network-family-autoselection");
    expect(launcher).toContain("HD Graphics (2000|2500|3000)|IvyBridge|SandyBridge");
    expect(launcher).toContain("LIBVA_DRIVER_NAME");
  });

  it("7. electron/linux-system.cjs obsługuje akcję unmute", async () => {
    const { linuxVolume } = require(path.join(ROOT, "electron/linux-system.cjs"));
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const res = await linuxVolume("unmute", {
      run: async (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        return cmd === "wpctl" ? { ok: true, out: "" } : { ok: false, out: "" };
      },
    });
    expect(res).toBe("ok");
    expect(calls[0]).toEqual({ cmd: "wpctl", args: ["set-mute", "@DEFAULT_AUDIO_SINK@", "0"] });
  });

  it("8. electron/browser-operator.cjs applySafeDomSkinOnTab działa dla bezpośredniego obiektu Playwright Page", async () => {
    const { applySafeDomSkinOnTab } = require(path.join(ROOT, "electron/browser-operator.cjs"));
    const addStyleTag = vi.fn().mockResolvedValue(undefined);
    const evaluate = vi.fn().mockResolvedValue(undefined);
    const fakePage = { addStyleTag, evaluate };
    const op = {
      activeTabId: "tab-1",
      tabs: new Map([["tab-1", fakePage]]),
    };
    const res = await applySafeDomSkinOnTab(op, "tab-1", "clean_cockpit", { badgeText: "Test" });
    expect(res.ok).toBe(true);
    expect(res.simulated).toBeFalsy();
    expect(addStyleTag).toHaveBeenCalledTimes(1);
    expect(evaluate).toHaveBeenCalledTimes(1);
  });
});
