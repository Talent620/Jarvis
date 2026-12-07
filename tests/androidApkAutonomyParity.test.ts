// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

// Minimalny shim localStorage + window przed importem store/hostBridgeResolver (czysto tryb mobile bez electronAPI)
const memStorage = new Map<string, string>();
if (typeof (globalThis as unknown as { localStorage?: unknown }).localStorage === "undefined") {
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStorage.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStorage.delete(k);
      },
      clear: () => memStorage.clear(),
    },
    configurable: true,
    writable: true,
  });
}

import { createLiveVoiceServer } from "../live-voice/server.mjs";
import { redactSecrets } from "../live-voice/config.mjs";
import { store } from "../src/lib/store";
import { resetGlobalCostLedgerForTests, getGlobalCostLedgerSummary } from "../src/lib/globalCostLedger";
import {
  buildHostMagicPairLink,
  clearHostBridgeEndpoints,
  connectDirectCloudTunnelOneClick,
  consumeStartupMagicPairFromLocation,
  getPreferredLiveBridgeUrl,
  resetHostBridgeForTests,
  resolveActiveHostBridge,
  saveHostBridgeEndpoints,
  setStandaloneMobileModeForTests,
} from "../src/lib/hostBridgeResolver";
import {
  repairAutonomousSystem,
  runAutonomousSelfDiagnostics,
  startAutonomousSupervisor,
  stopAutonomousSupervisor,
} from "../src/lib/autonomousSupervisor";
import { refreshAllEnginesStatus } from "../src/lib/engineManager";
import { checkGithubApkUpdate } from "../src/lib/githubReleaseUpdater";

const origFetch = globalThis.fetch;

describe("JARVIS Mesh 4.0 — Pełna Autonomia Android APK, Auto-Pairing LAN/Tailscale & Updater", () => {
  const tmpDirs: string[] = [];

  beforeEach(() => {
    memStorage.clear();
    resetHostBridgeForTests();
    resetGlobalCostLedgerForTests();
    store.setSettings({
      liveVoiceUrl: "http://127.0.0.1:3230",
      liveVoiceToken: "",
      ollamaUrl: "",
      modalUrl: "",
      provider: "auto",
      model: "auto",
      freeMode: false,
      keys: {
        modal: "",
        anthropic: "",
        gemini: "",
        xai: "",
        groq: "",
        cerebras: "",
        mistral: "",
        cohere: "",
        together: "",
        openrouter: "",
        nvidia: "",
        github: "",
      },
    });
  });

  afterEach(async () => {
    setStandaloneMobileModeForTests(null);
    globalThis.fetch = origFetch;
    await stopAutonomousSupervisor().catch(() => {});
    for (const d of tmpDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("Tryb A (Standalone Mobile LTE): brak electronAPI, ZERO odpytywania 127.0.0.1:3230 i 1-klik tunel HTTPS przy koszcie $0", async () => {
    setStandaloneMobileModeForTests(true);
    expect(getPreferredLiveBridgeUrl()).toBe("");

    const probedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      probedUrls.push(url);
      if (url.startsWith("https://apk-l4.trycloudflare.com/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 24,
            model: "Qwen/Qwen2.5-14B-Instruct",
            cu_rate_per_hour_estimated: 1.9,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }) as typeof fetch;

    await startAutonomousSupervisor();
    await refreshAllEnginesStatus(600);
    const diag = runAutonomousSelfDiagnostics();
    const rep = await repairAutonomousSystem();

    expect(diag.bridgeMode).toBe("standalone-mobile");
    expect(rep.diagnostics.bridgeMode).toBe("standalone-mobile");
    expect(probedUrls.some((u) => u.includes("127.0.0.1:3230"))).toBe(false);

    // 1-klik podłączenie tunelu HTTPS Google Colab bezpośrednio z Android APK
    const conn = await connectDirectCloudTunnelOneClick(
      "jarvis-colab://apk-l4.trycloudflare.com?token=tok_apk_free_999&model=Qwen%2FQwen2.5-14B-Instruct",
    );
    expect(conn.ok).toBe(true);
    expect(conn.kind).toBe("colab");
    expect(probedUrls.some((u) => u.includes("127.0.0.1:3230"))).toBe(false);

    const ledger = getGlobalCostLedgerSummary();
    expect(ledger.mode).toBe("FREE-FIRST");
    expect(ledger.totals.paidApiSpentUsd).toBe(0);
  });

  it("Tryb B (Paired LAN & Tailscale): Bearer/X-Jarvis-Token auth, CORS PNA dla Capacitora, post-connect WS auth frame bez tokena w URL", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-apk-bridge-"));
    tmpDirs.push(tmpDir);

    let simulatedRemoteIp = "192.168.1.44";
    const srv = createLiveVoiceServer({
      port: 0,
      host: "127.0.0.1",
      allowLan: true,
      warmup: false,
      dbPath: path.join(tmpDir, "mem.sqlite"),
      runtimeDir: path.join(tmpDir, "rt"),
      resolveRemoteAddress: () => simulatedRemoteIp,
      colabCliBridge: {
        colabCliUsage: async () => ({ ok: true, status: "REAL", balanceCu: 72.5, burnRateCuPerHour: 1.9 }),
      },
      kaggleCliBridge: {
        kaggleStatus: async () => ({ ok: true, installed: true, authenticated: true, username: "apk_paired_user", authMethod: "access_token" }),
      },
    });
    const info = await srv.start();

    try {
      // 1) Brak tokena -> 401
      const noTok = await origFetch(`${info.url}/api/bridge/pair-info`);
      expect(noTok.status).toBe(401);

      // 2) LAN IP z Bearer tokenem -> 200 na /api/bridge/pair-info, /api/colab/cli-usage i /api/kaggle/status
      const pairInfoRes = await origFetch(`${info.url}/api/bridge/pair-info`, {
        headers: { Authorization: `Bearer ${info.token}` },
      });
      expect(pairInfoRes.status).toBe(200);
      const pairData = (await pairInfoRes.json()) as { allowLan: boolean; magicLink: string };
      expect(pairData.allowLan).toBe(true);
      expect(pairData.magicLink.startsWith("jarvis-live://pair?")).toBe(true);

      const colabCliRes = await origFetch(`${info.url}/api/colab/cli-usage`, {
        headers: { Authorization: `Bearer ${info.token}` },
      });
      expect(colabCliRes.status).toBe(200);
      const colabJson = (await colabCliRes.json()) as { ok: boolean; balanceCu: number };
      expect(colabJson.ok).toBe(true);
      expect(colabJson.balanceCu).toBe(72.5);

      // 3) Tailscale IP (100.88.1.12) z X-Jarvis-Token -> 200
      simulatedRemoteIp = "100.88.1.12";
      const kaggleTsRes = await origFetch(`${info.url}/api/kaggle/status`, {
        headers: { "X-Jarvis-Token": info.token },
      });
      expect(kaggleTsRes.status).toBe(200);
      const kagJson = (await kaggleTsRes.json()) as { authenticated: boolean; username: string };
      expect(kagJson.authenticated).toBe(true);
      expect(kagJson.username).toBe("apk_paired_user");

      // 4) Preflight CORS + Private Network Access dla Capacitor / Android WebView
      for (const origin of ["capacitor://localhost", "https://localhost"]) {
        const optRes = await origFetch(`${info.url}/api/colab/cli-usage`, {
          method: "OPTIONS",
          headers: {
            Origin: origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
          },
        });
        expect(optRes.status).toBe(204);
        expect(optRes.headers.get("access-control-allow-origin")).toBe(origin);
        expect(optRes.headers.get("access-control-allow-private-network")).toBe("true");
        expect(String(optRes.headers.get("access-control-allow-headers") || "")).toMatch(/X-Jarvis-Token/i);
      }

      // 5) WebSocket post-connect frame auth (BEZ ?token= w URL!)
      const wsGood = new WebSocket(`${info.wsUrl}?sessionId=apk_ws_good`, {
        headers: { Origin: "capacitor://localhost" },
      });
      const events: string[] = [];
      await new Promise<void>((resolve, reject) => {
        wsGood.once("open", () => {
          wsGood.send(JSON.stringify({ type: "auth", token: info.token, client: "jarvis-ui" }));
        });
        wsGood.on("message", (data, isBin) => {
          if (isBin) return;
          const ev = JSON.parse(data.toString("utf8")) as { type: string };
          events.push(ev.type);
          if (ev.type === "session_ready") resolve();
        });
        wsGood.once("error", reject);
      });
      expect(events).toContain("auth_ok");
      expect(events).toContain("session_ready");
      wsGood.close();

      // 6) Zły token w ramce auth -> serwer zamyka połączenie kodem 4401
      const wsBad = new WebSocket(`${info.wsUrl}?sessionId=apk_ws_bad`);
      const closeCode = await new Promise<number>((resolve, reject) => {
        wsBad.once("open", () => {
          wsBad.send(JSON.stringify({ type: "auth", token: "invalid_secret_token" }));
        });
        wsBad.once("close", (code) => resolve(code));
        wsBad.once("error", reject);
      });
      expect(closeCode).toBe(4401);
    } finally {
      await srv.close();
    }
  });

  it("Failover trasy (LAN -> Tailscale -> Standalone), czyszczenie tokena z Magic Linku oraz GitHub APK Updater", async () => {
    setStandaloneMobileModeForTests(true);
    saveHostBridgeEndpoints({
      lanUrl: "http://192.168.1.44:3230",
      tailscaleUrl: "http://100.88.1.12:3230",
      token: "bridge_secret_tok_abc123",
      hostName: "asus-k53tk",
    });

    // LAN nie odpowiada, Tailscale odpowiada -> przełączenie na paired-tailscale
    const resTs = await resolveActiveHostBridge({
      forceProbe: true,
      fetchImpl: (async (url: string) => {
        if (url.startsWith("http://100.88.1.12:3230/api/health")) {
          return new Response(JSON.stringify({ ok: true, name: "JARVIS Live Voice", hostname: "asus-k53tk" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        throw new Error("LAN timeout");
      }) as typeof fetch,
    });
    expect(resTs.reachable).toBe(true);
    expect(resTs.mode).toBe("paired-tailscale");
    expect(resTs.baseUrl).toBe("http://100.88.1.12:3230");

    // Ani LAN, ani Tailscale nie odpowiadają -> automatyczny Standalone Mobile
    const resStandalone = await resolveActiveHostBridge({
      forceProbe: true,
      fetchImpl: (async () => {
        throw new Error("Offline host");
      }) as typeof fetch,
    });
    expect(resStandalone.reachable).toBe(false);
    expect(resStandalone.mode).toBe("standalone-mobile");
    expect(resStandalone.baseUrl).toBe("");
    expect(resStandalone.cloudFallbackActive).toBe(true);

    // Magic Link startup token consumption + natychmiastowe wyczyszczenie paska adresu via history.replaceState
    clearHostBridgeEndpoints();
    const magic = buildHostMagicPairLink({
      lanUrl: "http://192.168.1.77:3230",
      tailscaleUrl: "http://100.99.8.7:3230",
      token: "magic_tok_secret_987",
      hostName: "ubuntu-k53",
      appOrigin: "https://localhost",
    });
    const hashStart = magic.indexOf("#");
    const mockHistory = { replaceState: vi.fn() };
    const consumed = consumeStartupMagicPairFromLocation(
      {
        origin: "https://localhost",
        pathname: "/",
        search: "",
        hash: magic.slice(hashStart),
        href: magic,
      },
      mockHistory,
    );
    expect(consumed.consumed).toBe(true);
    expect(consumed.parsed?.lanUrl).toBe("http://192.168.1.77:3230");
    expect(consumed.parsed?.tailscaleUrl).toBe("http://100.99.8.7:3230");
    expect(store.settings.liveVoiceToken).toBe("magic_tok_secret_987");
    expect(mockHistory.replaceState).toHaveBeenCalledWith(null, "", "https://localhost/");
    expect(redactSecrets("ws://192.168.1.77:3230/ws/live?token=secret_123&lt=tok_999")).not.toContain("secret_123");

    // GitHub Release APK updater (nowsza wersja, aktualna wersja, błąd sieci)
    const newer = await checkGithubApkUpdate({
      currentVersion: "5.1.0",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            tag_name: "v5.2.0-jarvis-mesh-4",
            html_url: "https://github.com/Talent620/Jarvis/releases/tag/v5.2.0-jarvis-mesh-4",
            assets: [
              {
                name: "jarvis-apex-v4.apk",
                browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/v5.2.0-jarvis-mesh-4/jarvis-apex-v4.apk",
                size: 18_500_000,
              },
            ],
          }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(newer.updateAvailable).toBe(true);
    expect(newer.latestVersion).toBe("5.2.0");
    expect(newer.apkUrl).toContain(".apk");

    const same = await checkGithubApkUpdate({
      currentVersion: "5.1.0",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            tag_name: "v5.1.0-jarvis-mesh-4",
            html_url: "https://github.com/Talent620/Jarvis/releases/tag/v5.1.0-jarvis-mesh-4",
            assets: [{ name: "jarvis-apex-v4.apk", browser_download_url: "https://github.com/Talent620/Jarvis/releases/download/v5.1.0-jarvis-mesh-4/jarvis-apex-v4.apk" }],
          }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(same.updateAvailable).toBe(false);

    const offline = await checkGithubApkUpdate({
      currentVersion: "5.1.0",
      fetchImpl: (async () => {
        throw new Error("Network down");
      }) as typeof fetch,
    });
    expect(offline.offline).toBe(true);
    expect(offline.updateAvailable).toBe(false);
  });
});
