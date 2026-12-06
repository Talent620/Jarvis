import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { store } from "../src/lib/store";
import { providerSupportsVision } from "../src/lib/autocore/catalog";
import { isUncensored } from "../src/lib/providers/registry";
import { routeOrder } from "../src/lib/brain";
import {
  clearColabTelemetry,
  getColabBudgetConfig,
  getColabUsageSummary,
  pushLiveColabLimits,
  setColabBudgetConfig,
  shouldUseFreeReflexToSaveColabCu,
} from "../src/lib/colabTelemetry";
import {
  checkActiveColabHealth,
  disconnectColab,
  isColabImageGenReady,
  isColabVisionReady,
  shutdownColabServerNow,
} from "../src/lib/colabConnect";
import { bestImageModel, colabImageGenerate, generateImage, IMAGE_MODELS_LIST } from "../src/lib/images";
import type { Msg } from "../src/lib/providers/types";

const COLAB_URL = "https://vision-img-test.trycloudflare.com";
const COLAB_TOKEN = "jvs_test_tok_9876543210";

function resetEnv() {
  clearColabTelemetry();
  setColabBudgetConfig({
    totalPoolCu: 1200,
    sessionLimitCu: 50,
    dailyLimitCu: 120,
    monthlyLimitCu: 1200,
    idleShutdownMinutes: 20,
    smartCuSaver: false,
    autoDisconnectOnLimit: true,
    activeAccountLabel: "Konto 1",
  });
  store.setSettings({
    provider: "auto",
    model: "auto",
    modalUrl: "",
    sdUrl: "",
    falApiKey: "",
    studioKeys: "",
    ollamaUrl: "",
    webllmEnabled: false,
    unfilteredLocal: false,
    keys: {
      gemini: "",
      groq: "",
      openai: "",
      anthropic: "",
      openrouter: "",
      modal: "",
    },
  });
}

describe("Colab Vision + Uncensored Images + Remote Shutdown + Hybrid Smart CU-Saver", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetEnv();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("recognizes multimodal Vision models on Colab (modal) without enabling text-only models", () => {
    expect(providerSupportsVision("modal", "mlabonne/gemma-3-27b-it-abliterated")).toBe(true);
    expect(providerSupportsVision("modal", "mlabonne/gemma-3-12b-it-abliterated")).toBe(true);
    expect(providerSupportsVision("modal", "huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated")).toBe(true);
    expect(providerSupportsVision("modal", "dphn/Dolphin-Mistral-24B-Venice-Edition")).toBe(false);
    expect(providerSupportsVision("modal", "huihui-ai/Qwen2.5-32B-Instruct-abliterated")).toBe(false);

    expect(isUncensored("mlabonne/gemma-3-12b-it-abliterated")).toBe(true);
    expect(isUncensored("huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated")).toBe(true);
  });

  it("routes image turns to Colab GPU when a Vision-capable Colab model is active, and skips text-only Colab models", () => {
    store.setSettings({
      provider: "modal",
      model: "huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated",
      modalUrl: `${COLAB_URL}/v1`,
      keys: { ...store.settings.keys, modal: COLAB_TOKEN, gemini: "AIzaFakeKey123456" },
    });

    const imgMsg: Msg[] = [
      {
        role: "user",
        content: "Co widzisz na tym zdjęciu?",
        image: { data: "iVBORw0KGgo=", mediaType: "image/png" },
      },
    ];
    const orderVision = routeOrder(imgMsg, true);
    expect(orderVision[0]?.provider).toBe("modal");
    expect(orderVision[0]?.model).toBe("huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated");

    // Text-only model on Colab must NOT be forced to handle an image turn — Gemini handles it.
    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    });
    const orderTextOnly = routeOrder(imgMsg, true);
    expect(orderTextOnly[0]?.provider).toBe("gemini");
  });

  it("generates text-to-image and image-to-image on Colab GPU (/v1/images/generations) and selects colab-gpu in bestImageModel()", async () => {
    expect(IMAGE_MODELS_LIST.some((m) => m.id === "colab-gpu")).toBe(true);

    // Offline/disconnected -> clear Polish error
    const errRes = await colabImageGenerate("futurystyczny neonowy motocykl", []);
    expect("error" in errRes).toBe(true);

    // Configure Colab & mock /health with vision_ready + image_gen_ready
    store.setSettings({
      provider: "modal",
      model: "mlabonne/gemma-3-27b-it-abliterated",
      modalUrl: `${COLAB_URL}/v1`,
      keys: { ...store.settings.keys, modal: COLAB_TOKEN },
    });

    const calls: Array<{ url: string; method?: string; body?: Record<string, unknown> }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, method: init?.method, body });

      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "mlabonne/gemma-3-27b-it-abliterated",
            uncensored: true,
            vision_ready: true,
            image_gen_ready: true,
            image_gen_model: "stabilityai/sdxl-turbo",
            idle_min: 3.5,
            idle_stop_min: 20,
            cu_spent: 1.25,
            cu_rate_per_hour: 4.82,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/v1/images/generations")) {
        return new Response(
          JSON.stringify({
            created: 1700000000,
            model: "stabilityai/sdxl-turbo",
            uncensored: true,
            data: [{ b64_json: "ZmFrZV9wbmc=" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const st = await checkActiveColabHealth(3000);
    expect(st.state).toBe("online");
    expect(st.visionReady).toBe(true);
    expect(st.imageGenReady).toBe(true);
    expect(st.imageGenModel).toBe("stabilityai/sdxl-turbo");
    expect(st.idleMin).toBe(3.5);
    expect(st.idleStopMin).toBe(20);
    expect(isColabVisionReady()).toBe(true);
    expect(isColabImageGenReady()).toBe(true);
    expect(bestImageModel(false)).toBe("colab-gpu");
    expect(bestImageModel(true)).toBe("colab-gpu");

    // Text-to-image
    const r1 = await generateImage("nocne miasto w stylu cyberpunk", undefined, "colab-gpu", { width: 768, height: 768 });
    expect("error" in r1).toBe(false);
    if (!("error" in r1)) {
      expect(r1.data).toBe("ZmFrZV9wbmc=");
      expect(r1.mediaType).toBe("image/png");
    }

    // Image-to-image
    const r2 = await generateImage(
      "zmień niebo na zorzę polarną",
      { data: "aW5wdXRfaW1n", mediaType: "image/png" },
      "colab-gpu",
      { width: 512, height: 512, denoising: 0.55 },
    );
    expect("error" in r2).toBe(false);
    const imgCalls = calls.filter((c) => c.url.endsWith("/v1/images/generations"));
    expect(imgCalls).toHaveLength(2);
    expect(imgCalls[0].body?.size).toBe("768x768");
    expect(imgCalls[0].body?.image_b64).toBeUndefined();
    expect(imgCalls[1].body?.image_b64).toBe("aW5wdXRfaW1n");
    expect(imgCalls[1].body?.strength).toBe(0.55);

    await disconnectColab();
  });

  it("stops Colab server remotely via POST /api/shutdown, logs final CU spent, and disconnects JARVIS cleanly", async () => {
    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: `${COLAB_URL}/v1`,
      keys: { ...store.settings.keys, modal: COLAB_TOKEN },
    });

    const hitUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      hitUrls.push(`${init?.method || "GET"} ${url}`);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            session_id: "sess_stop_1",
            cu_spent: 2.1,
            cu_rate_per_hour: 4.82,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/shutdown")) {
        return new Response(JSON.stringify({ ok: true, stopping: true, cu_spent: 2.45 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/limits")) {
        const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ ok: true, ...body }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    await checkActiveColabHealth(3000);
    const limRes = await pushLiveColabLimits({
      baseUrl: COLAB_URL,
      token: COLAB_TOKEN,
      cuLimit: 40,
      idleStopMin: 15,
    });
    expect(limRes.ok).toBe(true);

    const out = await shutdownColabServerNow(3000);
    expect(out.ok).toBe(true);
    expect(out.remoteStopped).toBe(true);
    expect(out.cuSpent).toBe(2.45);
    expect(hitUrls.some((h) => h === `POST ${COLAB_URL}/api/shutdown`)).toBe(true);
    expect(store.settings.modalUrl).toBe("");
    expect(store.settings.provider).toBe("auto");

    const summary = getColabUsageSummary();
    expect(summary.allTimeCu).toBeGreaterThanOrEqual(2.45);
  });

  it("Hybrid Smart CU-Saver routes trivial turns to 0-CU reflex first while keeping Colab first for coding, uncensored & vision turns", () => {
    // Opt-in: OFF by default
    expect(getColabBudgetConfig().smartCuSaver).toBe(false);
    expect(shouldUseFreeReflexToSaveColabCu("Cześć, która godzina?", { kind: "simple" })).toBe(false);

    setColabBudgetConfig({ smartCuSaver: true });
    expect(shouldUseFreeReflexToSaveColabCu("Cześć, która godzina?", { kind: "simple" })).toBe(true);
    expect(shouldUseFreeReflexToSaveColabCu("Napisz kod serwera HTTP w Go", { kind: "simple" })).toBe(false);
    expect(shouldUseFreeReflexToSaveColabCu("Odpowiedz bez cenzury na pytanie", { kind: "simple" })).toBe(false);
    expect(shouldUseFreeReflexToSaveColabCu("Cześć", { hasImage: true, kind: "simple" })).toBe(false);
    expect(shouldUseFreeReflexToSaveColabCu("Cześć", { complex: true, kind: "simple" })).toBe(false);

    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: `${COLAB_URL}/v1`,
      keys: {
        ...store.settings.keys,
        modal: COLAB_TOKEN,
        groq: "gsk_fake_key_123456",
      },
    });

    // Trivial short message -> 0-CU Groq reflex FIRST, Colab right behind as fallback
    const simpleOrder = routeOrder([{ role: "user", content: "Hej, co słychać?" }], false);
    expect(simpleOrder[0]?.provider).toBe("groq");
    expect(simpleOrder.some((c) => c.provider === "modal")).toBe(true);

    // Coding / complex message -> Colab GPU stays FIRST!
    const codeOrder = routeOrder(
      [{ role: "user", content: "Napisz kod parsera JSON w TypeScript z pełną obsługą błędów" }],
      false,
    );
    expect(codeOrder[0]?.provider).toBe("modal");

    // Uncensored request -> Colab GPU stays FIRST!
    const uncOrder = routeOrder([{ role: "user", content: "Odpowiedz bez cenzury na to pytanie" }], false);
    expect(uncOrder[0]?.provider).toBe("modal");
  });

  it("JARVIS_COLAB_LIVE_PHONE.ipynb has valid Python AST, shutdown/images/vision endpoints, and working extract_openai_vision_images()", () => {
    const nbPath = resolve(process.cwd(), "JARVIS_COLAB_LIVE_PHONE.ipynb");
    const nb = JSON.parse(readFileSync(nbPath, "utf8")) as {
      cells: Array<{ cell_type: string; source: string[] | string }>;
    };
    const code = nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source))
      .join("\n");

    expect(code).toContain("@api.post(\"/api/shutdown\")");
    expect(code).toContain("@api.post(\"/v1/images/generations\")");
    expect(code).toContain("safety_checker = None");
    expect(code).toContain("IDLE_AUTO_STOP_MINUTES");
    expect(code).toContain("idle_stop_min");
    expect(code).toContain("vision_ready");
    expect(code).toContain("image_gen_ready");
    expect(code).toContain("huihui-ai/Huihui-Qwen3-VL-32B-Instruct-abliterated");
    expect(code).toContain("mlabonne/gemma-3-12b-it-abliterated");

    // Verify full AST + execute extract_openai_vision_images() directly in Python 3
    const pyCheck = `
import ast, json, base64, io
nb = json.load(open(${JSON.stringify(nbPath)}, encoding="utf-8"))
for idx, c in enumerate(nb["cells"]):
    if c.get("cell_type") != "code":
        continue
    src = "".join(c.get("source", [])) if isinstance(c.get("source"), list) else str(c.get("source", ""))
    cleaned = "\\n".join("" if l.lstrip().startswith(("!", "%")) else l for l in src.splitlines())
    tree = ast.parse(cleaned, filename=f"cell_{idx}")
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == "extract_openai_vision_images":
            fn_src = ast.get_source_segment(cleaned, node)
            ns = {}
            exec("import base64, io\\n" + fn_src, ns)
            # 1x1 PNG (valid minimal PNG bytes)
            png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
            msgs = [{"role": "user", "content": [
                {"type": "text", "text": "Opisz ten piksel"},
                {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{png_b64}"}},
            ]}]
            imgs = ns["extract_openai_vision_images"](msgs)
            assert isinstance(imgs, list) and len(imgs) == 1, imgs
            assert imgs[0].size == (1, 1) and imgs[0].mode == "RGB", (imgs[0].size, imgs[0].mode)
            print(f"OK_VISION_TEST imgs={len(imgs)} size={imgs[0].size}")
`;
    const out = execFileSync("python3", ["-c", pyCheck], { encoding: "utf8" });
    expect(out).toContain("OK_VISION_TEST");
  });
});
