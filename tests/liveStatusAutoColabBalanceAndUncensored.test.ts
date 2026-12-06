import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { store } from "../src/lib/store";
import { isUncensored, PROVIDERS } from "../src/lib/providers/registry";
import { COLAB_MODEL_CATALOG } from "../src/lib/modelHub";
import {
  checkActiveColabHealth,
  connectColabFromInput,
  describeActiveBrain,
  disconnectColab,
  getColabStatus,
  resetAutonomousColabDiscoveryState,
  shortModelLabel,
  subscribeColabStatus,
  tryAutonomousColabDiscovery,
} from "../src/lib/colabConnect";
import {
  clearColabTelemetry,
  getColabUsageSummary,
  recordColabHealthSample,
  setActualColabBalance,
  setColabBudgetConfig,
} from "../src/lib/colabTelemetry";
import {
  formatFreshnessAge,
  probeAllConfiguredModelsLive,
  subscribeLiveModelStatuses,
} from "../src/lib/liveModelStatus";
// @ts-expect-error ESM live server module
import { createLiveVoiceServer } from "../live-voice/server.mjs";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(process.cwd());
const originalFetch = globalThis.fetch;
const originalNavigator = globalThis.navigator;

function resetAll() {
  store.setSettings({
    provider: "auto",
    model: "auto",
    modalUrl: "",
    ollamaUrl: "",
    liveVoiceUrl: "",
    liveVoiceToken: "",
    webllmEnabled: false,
    keys: {
      gemini: "",
      groq: "",
      mistral: "",
      openrouter: "",
      openai: "",
      anthropic: "",
      modal: "",
    },
  });
  clearColabTelemetry();
  setColabBudgetConfig({
    totalPoolCu: 1200,
    sessionLimitCu: 50,
    dailyLimitCu: 120,
    monthlyLimitCu: 1200,
    autoDisconnectOnLimit: true,
    activeAccountLabel: "Konto 1",
  });
  resetAutonomousColabDiscoveryState();
}

describe("Live Model Status, Zero-Click Auto-Colab, Real-Time CU Balance & Strong Uncensored Models", () => {
  beforeEach(async () => {
    resetAll();
    await disconnectColab();
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "navigator", { value: originalNavigator, configurable: true, writable: true });
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "navigator", { value: originalNavigator, configurable: true, writable: true });
    await disconnectColab();
    resetAll();
  });

  describe("1. Saldo Colaba i kalibracja CU", () => {
    it("synchronizuje dokładne saldo CU i odejmuje kolejne zużycie na bieżąco bez podwójnego liczenia", () => {
      recordColabHealthSample({
        endpoint: "https://old-session.trycloudflare.com",
        gpu: "NVIDIA L4",
        vramGb: 22.5,
        model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
        cuSpent: 10.0,
      });

      // Użytkownik widzi w panelu Google Colab np. 1147.8 CU i synchronizuje jednym kliknięciem
      setActualColabBalance(1147.8);
      const afterCalib = getColabUsageSummary();
      expect(afterCalib.balanceCalibrated).toBe(true);
      expect(afterCalib.remainingPoolCu).toBe(1147.8);
      expect(afterCalib.activeRateCuPerHour).toBe(0);
      expect(afterCalib.activeGpuHoursLeft).toBeNull();

      // Kolejna sesja / próbka /health zużywa 2.3 CU → saldo na żywo spada dokładnie o 2.3 CU!
      recordColabHealthSample({
        endpoint: "https://new-session.trycloudflare.com",
        gpu: "NVIDIA L4",
        vramGb: 22.5,
        model: "TheDrummer/Cydonia-24B-v4.3",
        cuSpent: 2.3,
      });
      const updated = getColabUsageSummary("https://new-session.trycloudflare.com");
      expect(updated.remainingPoolCu).toBe(1145.5);
    });

    it("nie ufa saldu ani stawce twierdzonej przez endpoint runtime; zachowuje pozostałą telemetrię", async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(
            JSON.stringify({
              ok: true,
              session_id: "cs_live_987",
              gpu: "NVIDIA L4",
              vram_gb: 22.5,
              vram_used_gb: 17.2,
              vram_free_gb: 5.3,
              model: "TheDrummer/Cydonia-24B-v4.3",
              uncensored: true,
              cu_spent: 0.45,
              cu_limit: 50,
              cu_rate_per_hour: 4.82,
              colab_balance_cu: 982.5,
              colab_balance_source: "provider_api",
              tokens_per_sec: 32.4,
              expires_in_min: 55,
              voice_tts: true,
              voice_asr: true,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }) as unknown as typeof fetch;

      const res = await connectColabFromInput("jarvis-colab://cydonia-live.trycloudflare.com?token=tok_cyd_123");
      expect(res.ok).toBe(true);
      const st = getColabStatus();
      expect(st.vramUsedGb).toBe(17.2);
      expect(st.tokensPerSec).toBe(32.4);
      expect(st.uncensored).toBe(true);
      expect(st.cuRatePerHour).toBeUndefined();

      const summary = describeActiveBrain(true, st, store.settings);
      expect(summary.uncensored).toBe(true);
      expect(summary.modelShort).toBe("Cydonia-24B");

      const usage = getColabUsageSummary(st.endpoint);
      expect(usage.remainingPoolCu).toBe(1199.55);
      expect(usage.balanceSource).toBe("configured_budget");

      // Silent background heartbeat NIE miga stanem "checking"
      const states: string[] = [];
      const off = subscribeColabStatus((s) => states.push(s.state));
      states.length = 0;
      await checkActiveColabHealth(2000, { silent: true });
      off();
      expect(states).not.toContain("checking");
      expect(states[states.length - 1]).toBe("online");
    });
  });

  describe("2. Autonomiczne auto-dodawanie Colaba (zero klików: schowek + Ubuntu :3230)", () => {
    it("automatycznie wykrywa nowy link jarvis-colab:// w schowku, weryfikuje /health i łączy bez ponawiania w pętli", async () => {
      const pairing = "jarvis-colab://auto-clip.trycloudflare.com?token=tok_auto_clip_55&model=mlabonne/gemma-3-27b-it-abliterated";
      Object.defineProperty(globalThis, "navigator", {
        value: {
          clipboard: {
            readText: vi.fn(async () => pairing),
          },
        },
        configurable: true,
        writable: true,
      });

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) {
          return new Response(
            JSON.stringify({
              ok: true,
              gpu: "NVIDIA L4",
              vram_gb: 22.5,
              model: "mlabonne/gemma-3-27b-it-abliterated",
              uncensored: true,
              cu_spent: 0.1,
              cu_limit: 50,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }) as unknown as typeof fetch;

      const first = await tryAutonomousColabDiscovery();
      expect(first.connected).toBe(true);
      expect(first.source).toBe("clipboard");
      expect(store.settings.provider).toBe("modal");
      expect(store.settings.model).toBe("mlabonne/gemma-3-27b-it-abliterated");

      // Drugie wywołanie na tym samym działającym linku nie powtarza łączenia
      const second = await tryAutonomousColabDiscovery();
      expect(second.connected).toBe(false);
    });

    it("autonomicznie pobiera i łączy aktywny Colab podpięty do serwera Ubuntu JARVIS Live (:3230/api/colab/pairing)", async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-auto-colab-"));
      const liveToken = "live_tok_sync_777";
      const srv = createLiveVoiceServer({
        port: 0,
        host: "127.0.0.1",
        token: liveToken,
        runtimeDir: path.join(tmpDir, "runtime"),
        dbPath: path.join(tmpDir, "memory.sqlite"),
        colabHealthProbe: async () => ({
          ok: true,
          data: {
            ok: true,
            gpu: "NVIDIA A100-SXM4-40GB",
            vram_gb: 40.0,
            model: "huihui-ai/Qwen3-32B-abliterated",
            cu_spent: 0.25,
            cu_limit: 50,
          },
        }),
      });

      await srv.start();
      try {
        const addr = srv.server.address();
        const port = typeof addr === "object" && addr ? addr.port : 0;
        const liveBase = `http://127.0.0.1:${port}`;

        // 1) Bez tokenu → 401
        const unauth = await originalFetch(`${liveBase}/api/colab/pairing`);
        expect(unauth.status).toBe(401);

        // 2) Podepnij Colab na serwerze Ubuntu (jak z connect-colab.sh lub drugiego urządzenia)
        const connRes = await originalFetch(`${liveBase}/api/colab/connect`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Live-Token": liveToken },
          body: JSON.stringify({
            pairing: "jarvis-colab://ubuntu-synced.trycloudflare.com?token=tok_ubuntu_colab_88&model=huihui-ai/Qwen3-32B-abliterated",
          }),
        });
        expect(connRes.status).toBe(200);

        // 3) JARVIS (np. Electron / Android sparowany z Ubuntu) wywołuje tryAutonomousColabDiscovery()
        store.setSettings({ liveVoiceUrl: liveBase, liveVoiceToken: liveToken });
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.startsWith(liveBase)) {
            return originalFetch(input, init);
          }
          if (url === "https://ubuntu-synced.trycloudflare.com/health") {
            return new Response(
              JSON.stringify({
                ok: true,
                gpu: "NVIDIA A100-SXM4-40GB",
                vram_gb: 40.0,
                model: "huihui-ai/Qwen3-32B-abliterated",
                uncensored: true,
                cu_spent: 0.25,
                cu_limit: 50,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(JSON.stringify({ ok: false }), { status: 404 });
        }) as unknown as typeof fetch;

        const disc = await tryAutonomousColabDiscovery();
        expect(disc.connected).toBe(true);
        expect(disc.source).toBe("live_server");
        expect(store.settings.modalUrl).toBe("https://ubuntu-synced.trycloudflare.com/v1");
        expect(store.settings.model).toBe("huihui-ai/Qwen3-32B-abliterated");
      } finally {
        await srv.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("3. Status wszystkich modeli na żywo (probeAllConfiguredModelsLive)", () => {
    it("odświeża na żywo Colab, Ollamę, JARVIS Live, chmurę i WebLLM oraz formatuje świeżość", async () => {
      expect(formatFreshnessAge(Date.now() - 2000)).toContain("przed chwilą");
      expect(formatFreshnessAge(Date.now() - 18_000)).toBe("18 s temu");

      store.setSettings({
        provider: "modal",
        model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
        modalUrl: "https://live-probe.trycloudflare.com/v1",
        ollamaUrl: "http://127.0.0.1:11434",
        ollamaModelComplex: "huihui_ai/qwen3-abliterated:32b",
        liveVoiceUrl: "http://127.0.0.1:3230",
        webllmEnabled: true,
        keys: { ...store.settings.keys, modal: "tok_probe_1", openrouter: "sk-or-test-key" },
      });

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://live-probe.trycloudflare.com/health") {
          return new Response(
            JSON.stringify({
              ok: true,
              gpu: "NVIDIA L4",
              vram_gb: 22.5,
              vram_used_gb: 16.4,
              model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
              uncensored: true,
              tokens_per_sec: 29.5,
              voice_tts: true,
              voice_asr: true,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes(":11434/api/tags")) {
          return new Response(
            JSON.stringify({ models: [{ name: "huihui_ai/qwen3-abliterated:32b" }, { name: "dolphin3" }] }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes(":3230/api/health")) {
          return new Response(JSON.stringify({ ok: true, name: "JARVIS Live Voice", mode: "fast" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }) as unknown as typeof fetch;

      let notifiedCount = 0;
      const off = subscribeLiveModelStatuses((snap) => {
        if (snap.items.length > 0) notifiedCount += 1;
      });
      const snap = await probeAllConfiguredModelsLive(2500);
      off();

      expect(notifiedCount).toBeGreaterThanOrEqual(1);
      const colabItem = snap.items.find((x) => x.id === "colab");
      const ollamaItem = snap.items.find((x) => x.id === "ollama");
      const liveItem = snap.items.find((x) => x.id === "live");
      const cloudItem = snap.items.find((x) => x.id === "cloud:openrouter");
      const webllmItem = snap.items.find((x) => x.id === "webllm");

      expect(colabItem?.state).toBe("online");
      expect(colabItem?.uncensored).toBe(true);
      expect(colabItem?.detail).toContain("VRAM 16.4/22.5 GB");
      expect(colabItem?.detail).toContain("29.5 tok/s");
      expect(ollamaItem?.state).toBe("online");
      expect(ollamaItem?.uncensored).toBe(true);
      expect(ollamaItem?.detail).toContain("2 modeli");
      expect(liveItem?.state).toBe("online");
      expect(cloudItem?.state).toBe("ready");
      expect(webllmItem?.state).toBe("ready");
    });
  });

  describe("4. Bardzo mocne modele totalnie bez cenzury + poprawki hot-swap w notatniku Colab", () => {
    it("zawiera zweryfikowane mocne modele bez cenzury w Colab, OpenRouter i Ollama oraz rozpoznaje je w isUncensored", () => {
      const uncensoredColab = COLAB_MODEL_CATALOG.filter((m) => m.uncensored);
      expect(uncensoredColab.length).toBeGreaterThanOrEqual(10);

      const expectedIds = [
        "huihui-ai/Llama-3.3-70B-Instruct-abliterated",
        "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated",
        "huihui-ai/Qwen3-32B-abliterated",
        "huihui-ai/DeepSeek-R1-Distill-Qwen-32B-abliterated",
        "mlabonne/gemma-3-27b-it-abliterated",
        "TheDrummer/Cydonia-24B-v4.3",
        "dphn/Dolphin-Mistral-24B-Venice-Edition",
        "mlabonne/Qwen3-14B-abliterated",
        "huihui-ai/DeepSeek-R1-Distill-Qwen-14B-abliterated",
      ];
      for (const id of expectedIds) {
        expect(COLAB_MODEL_CATALOG.some((m) => m.id === id)).toBe(true);
        expect(isUncensored(id)).toBe(true);
      }

      expect(shortModelLabel("TheDrummer/Cydonia-24B-v4.3")).toBe("Cydonia-24B");
      expect(shortModelLabel("huihui-ai/DeepSeek-R1-Distill-Qwen-32B-abliterated")).toBe("DeepSeek-R1-32B");
      expect(shortModelLabel("huihui-ai/Qwen3-32B-abliterated")).toBe("Qwen3-32B");

      const orIds = PROVIDERS.openrouter.models.map((m) => m.id);
      expect(orIds).toContain("cognitivecomputations/dolphin-mistral-24b-venice-edition:free");
      expect(orIds).toContain("thedrummer/cydonia-24b-v4.1");
      expect(orIds).toContain("thedrummer/valkyrie-49b-v1");
      expect(orIds).toContain("nousresearch/hermes-3-llama-3.1-405b");

      const olIds = PROVIDERS.ollama.models.map((m) => m.id);
      expect(olIds).toContain("huihui_ai/qwen3-abliterated:32b");
      expect(olIds).toContain("huihui_ai/deepseek-r1-abliterated:32b");
      expect(olIds).toContain("huihui_ai/gemma3-abliterated:27b");
    });

    it("JARVIS_COLAB_LIVE_PHONE.ipynb dobiera 70B na A100-80GB, 35B na A100-40GB, 24B/27B na L4 i nie zawiera błędów estimate_vram_fit / bnb_cfg", async () => {
      const nbPath = path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
      const pyVerify = [
        "import ast, json, sys",
        "nb = json.load(open(sys.argv[1], encoding='utf-8'))",
        "src = ''.join(nb['cells'][1]['source'])",
        "ast.parse(src)",
        "assert 'estimate_vram_fit(' not in src, 'Stary NameError estimate_vram_fit nadal istnieje!'",
        "assert 'bnb_cfg' not in src, 'Stary NameError bnb_cfg nadal istnieje!'",
        "assert 'vram_used_gb' in src and 'tokens_per_sec' in src and 'colab_balance_cu' in src",
        "ns = {'__name__': 'verify_colab'}",
        "exec(src, ns)",
        "hw_l4 = {'vram_gb': 22.5, 'quantization_support': {'fp16': True, 'bf16': True, 'fp8': True, 'int4_bnb': True}}",
        "hw_a40 = {'vram_gb': 40.0, 'quantization_support': {'fp16': True, 'bf16': True, 'fp8': False, 'int4_bnb': True}}",
        "hw_a80 = {'vram_gb': 80.0, 'quantization_support': {'fp16': True, 'bf16': True, 'fp8': False, 'int4_bnb': True}}",
        "assert ns['pick_phone_model']('AUTO (najmocniejszy dopasowany do GPU)', hw_a80)[0]['id'] == 'huihui-ai/Llama-3.3-70B-Instruct-abliterated'",
        "assert ns['pick_phone_model']('AUTO (najmocniejszy dopasowany do GPU)', hw_a40)[0]['id'] == 'huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated'",
        "assert ns['pick_phone_model']('AUTO (najmocniejszy dopasowany do GPU)', hw_l4)[0]['id'] == 'dphn/Dolphin-Mistral-24B-Venice-Edition'",
        "l4_ids = [c[0]['id'] for c in ns['candidate_phone_models']('AUTO (najmocniejszy dopasowany do GPU)', hw_l4)]",
        "assert 'TheDrummer/Cydonia-24B-v4.3' in l4_ids",
        "assert 'mlabonne/gemma-3-27b-it-abliterated' in l4_ids",
        "print('COLAB_UNCENSORED_AND_HOTSWAP_OK')",
      ].join("\n");

      const { stdout } = await execFileAsync("python3", ["-c", pyVerify, nbPath]);
      expect(stdout.trim()).toBe("COLAB_UNCENSORED_AND_HOTSWAP_OK");
    });
  });
});
