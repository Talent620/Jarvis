import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyQuickModelChoice,
  buildPersonalTrainingDatasetJsonl,
  COLAB_MODEL_CATALOG,
  fetchColabModelCatalog,
  listModelDirectory,
  listReadyQuickModels,
  MODEL_DIRECTORY_CATEGORIES,
  switchColabModelLive,
} from "../src/lib/modelHub";
import { store } from "../src/lib/store";

const REPO_ROOT = path.resolve(process.cwd());

describe("JARVIS Model Hub — wybór modeli 1 klik, live Colab hot-swap i eksport QLoRA", () => {
  const originalSettings = { ...store.settings, keys: { ...store.settings.keys } };

  beforeEach(() => {
    vi.restoreAllMocks();
    store.setSettings({
      provider: "auto",
      model: "auto",
      modalUrl: "",
      ollamaUrl: "",
      keys: { ...originalSettings.keys, modal: "", groq: "", gemini: "", anthropic: "" },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.setSettings({ ...originalSettings, keys: { ...originalSettings.keys } });
  });

  it("listReadyQuickModels pokazuje tylko realnie gotowe mózgi użytkownika i przełącza w 1 klik", () => {
    store.setSettings({
      ollamaUrl: "http://127.0.0.1:11434",
      keys: { ...store.settings.keys, groq: "gsk_ready_key" },
    });
    const list = listReadyQuickModels();
    expect(list.some((x) => x.kind === "auto")).toBe(true);
    expect(list.some((x) => x.provider === "groq")).toBe(true);
    expect(list.some((x) => x.provider === "ollama")).toBe(true);
    expect(list.some((x) => x.provider === "anthropic")).toBe(false);

    const groqChoice = list.find((x) => x.provider === "groq")!;
    const msg = applyQuickModelChoice(groqChoice);
    expect(msg).toContain("Aktywny model");
    expect(store.settings.provider).toBe("groq");
    expect(store.settings.model).toBe(groqChoice.model);
  });

  it("fetchColabModelCatalog i switchColabModelLive pobierają katalog VRAM i przełączają model na żywo na Colab GPU", async () => {
    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: "https://l4-swap.trycloudflare.com/v1",
      keys: { ...store.settings.keys, modal: "tok_swap" },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/catalog")) {
        return new Response(
          JSON.stringify({
            ok: true,
            models: [
              { id: "dphn/Dolphin-Mistral-24B-Venice-Edition", fits: true, est_vram_gb: 16.7, active: true },
              { id: "speakleash/Bielik-11B-v2.6-Instruct", fits: true, est_vram_gb: 8.6, active: false },
              { id: "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated", fits: false, est_vram_gb: 24.9, active: false },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/switch-model") && init?.method === "POST") {
        return new Response(
          JSON.stringify({ ok: true, model: "speakleash/Bielik-11B-v2.6-Instruct", load_sec: 28.4 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            gpu: "NVIDIA L4",
            vram_gb: 22.5,
            model: "speakleash/Bielik-11B-v2.6-Instruct",
            cu_spent: 2.1,
            cu_limit: 50,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });

    const cat = await fetchColabModelCatalog(2000);
    expect(cat.length).toBe(3);
    expect(cat.find((m) => m.id.includes("Bielik"))?.fits).toBe(true);
    expect(cat.find((m) => m.id.includes("35B"))?.fits).toBe(false);

    const sw = await switchColabModelLive("speakleash/Bielik-11B-v2.6-Instruct", 5000);
    expect(sw.ok).toBe(true);
    expect(sw.model).toBe("speakleash/Bielik-11B-v2.6-Instruct");
    expect(store.settings.model).toBe("speakleash/Bielik-11B-v2.6-Instruct");
  });

  it("buildPersonalTrainingDatasetJsonl redaguje sekrety i generuje poprawny plik JSONL ChatML", () => {
    const prevMem = [...(store.data.memory || [])];
    store.data.memory = [
      ...prevMem,
      { id: "m1", key: "ulubiony_jezyk", value: "TypeScript i elektronika STM32" },
      { id: "m2", key: "tajny_klucz", value: "gsk_supersecretkey1234567890" },
    ];
    try {
      const { jsonl, examplesCount } = buildPersonalTrainingDatasetJsonl();
      expect(examplesCount).toBeGreaterThanOrEqual(3);
      expect(jsonl).toContain("TypeScript i elektronika STM32");
      expect(jsonl).not.toContain("gsk_supersecretkey1234567890");
      const lines = jsonl.trim().split("\n");
      expect(lines.length).toBe(examplesCount);
      for (const ln of lines) {
        const obj = JSON.parse(ln);
        expect(Array.isArray(obj.messages)).toBe(true);
      }
    } finally {
      store.data.memory = prevMem;
    }
  });

  it("COLAB_MODEL_CATALOG ma 9 zweryfikowanych modeli, a JARVIS_TRAIN_MY_MODEL_COLAB.ipynb i JARVIS_COLAB_LIVE_PHONE.ipynb mają poprawny AST", () => {
    expect(COLAB_MODEL_CATALOG.length).toBeGreaterThanOrEqual(9);
    const phoneRaw = fs.readFileSync(path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    expect(phoneRaw).toContain("/api/catalog");
    expect(phoneRaw).toContain("/api/switch-model");

    const trainerPath = path.join(REPO_ROOT, "JARVIS_TRAIN_MY_MODEL_COLAB.ipynb");
    expect(fs.existsSync(trainerPath)).toBe(true);
    const trainerRaw = fs.readFileSync(trainerPath, "utf8");
    expect(trainerRaw).toContain("FastLanguageModel");
    expect(trainerRaw).toContain("save_pretrained_gguf");
    expect(trainerRaw).toContain("MAX_CU_BUDGET");

    execFileSync("python3", [
      "-c",
      `import ast, json, sys
for p in sys.argv[1:]:
    nb = json.load(open(p, encoding="utf-8"))
    for c in nb["cells"]:
        if c.get("cell_type") == "code":
            src = "".join(c.get("source", []))
            clean = "\\n".join(l for l in src.splitlines() if not l.lstrip().startswith(("!", "%")))
            ast.parse(clean)
`,
      path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb"),
      trainerPath,
    ]);
  });

  it("MODEL_DIRECTORY_CATEGORIES i listModelDirectory udostępniają 5 standardowych kategorii z opisami foto/wideo/wizja/kod/głos", () => {
    const ids = MODEL_DIRECTORY_CATEGORIES.map((c) => c.id);
    expect(ids).toEqual(["image_gen_edit", "video_gen", "vision_vlm", "coding_reasoning", "chat_voice"]);
    for (const cat of MODEL_DIRECTORY_CATEGORIES) {
      expect(cat.title.length).toBeGreaterThan(2);
      expect(cat.description.length).toBeGreaterThan(15);
      const entries = listModelDirectory(cat.id);
      expect(entries.length).toBeGreaterThanOrEqual(1);
      for (const e of entries) {
        expect(e.strengths.length).toBeGreaterThan(10);
        expect(e.bestFor.length).toBeGreaterThan(5);
        expect(e.hardwareNote.length).toBeGreaterThan(3);
      }
    }
    const imageIds = listModelDirectory("image_gen_edit").map((e) => e.id);
    expect(imageIds).toContain("black-forest-labs/FLUX.2-klein-4B");
    expect(imageIds).toContain("black-forest-labs/FLUX.1-schnell");
    expect(imageIds).toContain("stabilityai/sdxl-turbo");
    const videoIds = listModelDirectory("video_gen").map((e) => e.id);
    expect(videoIds).toContain("Wan-AI/Wan2.2-TI2V-5B-Diffusers");

    const all = listModelDirectory();
    expect(all.length).toBeGreaterThanOrEqual(18);
    expect(all.every((e) => !/face.?swap|deepfake|undress/i.test(`${e.id} ${e.label} ${e.strengths}`))).toBe(true);
  });
});
