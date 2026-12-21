import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isIncognitoActive,
  setIncognitoActive,
  subscribeIncognito,
  toggleIncognitoActive,
} from "../src/lib/incognitoSession";
import { autoCaptureLiveMemoryFact } from "../src/lib/liveConversationIntelligence";
import { enableOneClickUnfilteredFreeMode, listFreeModelPresets, listReadyQuickModels } from "../src/lib/modelHub";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { parseLiveIncognitoCommand } from "../live-voice/server.mjs";
import { routeVoiceIntent } from "../live-voice/router.mjs";
import { streamVoiceLlm } from "../live-voice/llm.mjs";
import * as colabConnect from "../src/lib/colabConnect";
import { store } from "../src/lib/store";

describe("JARVIS 7.0 — Darmowe modele 18+ (0,00 PLN) + Prawdziwy Tryb Incognito", () => {
  beforeEach(() => {
    setIncognitoActive(false);
    store.setSettings({
      keys: { openrouter: "", nvidia: "", cohere: "", groq: "" },
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModelUncensored: "",
      unfilteredLocal: false,
      freeMode: true,
    });
  });

  it("incognitoSession działa wyłącznie w RAM, powiadamia subskrybentów i blokuje zapis wspomnień", () => {
    const events: boolean[] = [];
    const unsub = subscribeIncognito((v) => events.push(v));
    expect(isIncognitoActive()).toBe(false);

    setIncognitoActive(true);
    expect(isIncognitoActive()).toBe(true);
    expect(autoCaptureLiveMemoryFact("Mam na imię Tomek i pracuję nad nowym projektem")).toBe(false);

    expect(toggleIncognitoActive()).toBe(false);
    expect(events).toEqual([true, false]);
    unsub();
  });

  it("parseLiveIncognitoCommand rozpoznaje głosowe włączanie i wyłączanie trybu incognito", () => {
    expect(parseLiveIncognitoCommand("włącz tryb incognito")).toBe("enable");
    expect(parseLiveIncognitoCommand("rozmowa bez pamięci")).toBe("enable");
    expect(parseLiveIncognitoCommand("wyłącz tryb incognito")).toBe("disable");
    expect(parseLiveIncognitoCommand("zapisuj rozmowę")).toBe("disable");
    expect(parseLiveIncognitoCommand("jaka jest pogoda")).toBe("none");
  });

  it("listFreeModelPresets zwraca darmowe modele bez cenzury i standardowe z realnym statusem dostępności", () => {
    store.setSettings({ keys: { openrouter: "sk-or-v1-testkey", nvidia: "nvapi-testkey", cohere: "", groq: "" } });
    const list = listFreeModelPresets();
    const dolphin = list.find((m) => m.id === "or-dolphin-venice-free");
    expect(dolphin?.uncensored).toBe(true);
    expect(dolphin?.availableNow).toBe(true);
    const nv = list.find((m) => m.id === "nv-lightning-30b");
    expect(nv?.availableNow).toBe(true);
    const co = list.find((m) => m.id === "cohere-command-a");
    expect(co?.availableNow).toBe(false);
  });

  it("enableOneClickUnfilteredFreeMode wybiera OpenRouter Venice, Ollamę 18+ lub uczciwy fallback", () => {
    // 1) OpenRouter obecny
    store.setSettings({ keys: { openrouter: "sk-or-v1-test", nvidia: "nvapi-x", cohere: "", groq: "" } });
    const r1 = enableOneClickUnfilteredFreeMode({ withIncognito: true });
    expect(r1.provider).toBe("openrouter");
    expect(r1.model).toBe("cognitivecomputations/dolphin-mistral-24b-venice-edition:free");
    expect(r1.isTrulyUncensored).toBe(true);
    expect(isIncognitoActive()).toBe(true);

    // 2) Brak OpenRouter, obecna lokalna Ollama uncensored
    setIncognitoActive(false);
    store.setSettings({
      keys: { openrouter: "", nvidia: "nvapi-x", cohere: "", groq: "" },
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModelUncensored: "dolphin-mistral",
    });
    const r2 = enableOneClickUnfilteredFreeMode();
    expect(r2.provider).toBe("ollama");
    expect(r2.model).toBe("dolphin-mistral");
    expect(r2.isTrulyUncensored).toBe(true);

    // 3) Tylko NVIDIA (uczciwa informacja o filtrach serwerowych)
    store.setSettings({
      keys: { openrouter: "", nvidia: "nvapi-x", cohere: "", groq: "" },
      ollamaUrl: "",
      ollamaModelUncensored: "",
    });
    const r3 = enableOneClickUnfilteredFreeMode();
    expect(r3.provider).toBe("nvidia");
    expect(r3.isTrulyUncensored).toBe(false);
    expect(r3.message).toContain("dolphin-mistral");
  });

  it("localToolCommands rozpoznaje komendy głosowe dla Incognito i trybu bez cenzury", () => {
    expect(parseLocalToolCommand("włącz tryb incognito")).toEqual({
      name: "ui_command",
      input: { type: "incognito", enabled: true },
    });
    expect(parseLocalToolCommand("wyłącz tryb incognito")).toEqual({
      name: "ui_command",
      input: { type: "incognito", enabled: false },
    });
    expect(parseLocalToolCommand("włącz tryb bez cenzury")).toEqual({
      name: "ui_command",
      input: { type: "unfiltered_free_mode" },
    });
    expect(vi.isMockFunction(enableOneClickUnfilteredFreeMode)).toBe(false);
  });

  it("enableOneClickUnfilteredFreeMode przełącza na aktywny Colab GPU bez freeMode i bez zostawania na NVIDIA", () => {
    const cfgSpy = vi.spyOn(colabConnect, "isColabConfigured").mockReturnValue(true);
    const stSpy = vi.spyOn(colabConnect, "getColabStatus").mockReturnValue({
      configured: true,
      state: "online",
      model: "TheDrummer/Cydonia-24B-v4.3",
      gpu: "NVIDIA L4",
    });
    store.setSettings({
      provider: "nvidia",
      model: "nvidia/nemotron-3.5-lightning-30b-a3b",
      freeMode: true,
      onDeviceOnly: true,
      unfilteredLocal: false,
    });
    const res = enableOneClickUnfilteredFreeMode();
    expect(res.ok).toBe(true);
    expect(res.provider).toBe("modal");
    expect(res.model).toBe("TheDrummer/Cydonia-24B-v4.3");
    expect(store.settings.provider).toBe("modal");
    expect(store.settings.model).toBe("TheDrummer/Cydonia-24B-v4.3");
    expect(store.settings.unfilteredLocal).toBe(true);
    expect(store.settings.freeMode).toBe(false);
    expect(store.settings.onDeviceOnly).toBe(false);
    cfgSpy.mockRestore();
    stSpy.mockRestore();
  });

  it("routeVoiceIntent propaguje unfiltered + timeout_ms, a streamVoiceLlm przy 503 z Colaba nie spada do ocenzurowanych API", async () => {
    const routed = routeVoiceIntent("cześć", {
      requestedMode: "auto",
      profilesConfig: {
        manual_model_override: {
          provider: "openai_compatible",
          endpoint: "https://example.trycloudflare.com",
          model: "TheDrummer/Cydonia-24B-v4.3",
          unfiltered: true,
          timeout_ms: 35000,
        },
      },
    });
    expect(routed.profile.unfiltered).toBe(true);
    expect(routed.profile.timeout_ms).toBe(35000);
    expect(routed.timeoutBudgetMs).toBe(35000);

    const calledProviders: string[] = [];
    const llmRes = await streamVoiceLlm({
      messages: [{ role: "user", content: "hej" }],
      profile: routed.profile,
      mode: "FAST",
      timeoutBudgetMs: routed.timeoutBudgetMs,
      customStreamProvider: async ({ profile }) => {
        calledProviders.push(String(profile.provider));
        const err = new Error('OpenAI-compat HTTP 503: {"error":{"message":"Trwa przełączanie modelu na GPU"}}') as Error & { status?: number };
        err.status = 503;
        throw err;
      },
    });
    expect(calledProviders).toEqual(["openai_compatible"]);
    expect(llmRes.provider).toBe("colab_switching");
    expect(llmRes.model).toBe("TheDrummer/Cydonia-24B-v4.3");
    expect(llmRes.fellBack).toBe(true);
    expect(llmRes.text).toContain("przełączanie modelu bez cenzury");
  });

  it("listFreeModelPresets i listReadyQuickModels wyraźnie oznaczają Colab NSFW, darmowy Venice :free i płatne ($ kredyty)", () => {
    const cfgSpy = vi.spyOn(colabConnect, "isColabConfigured").mockReturnValue(true);
    const stSpy = vi.spyOn(colabConnect, "getColabStatus").mockReturnValue({
      configured: true,
      state: "online",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      gpu: "NVIDIA L4",
      vramGb: 22.49,
      uncensored: true,
    });
    store.setSettings({
      keys: { openrouter: "sk-or-v1-testkey", nvidia: "", cohere: "", groq: "" },
      modalUrl: "https://example.trycloudflare.com/v1",
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
    });

    const freePresets = listFreeModelPresets();
    expect(freePresets[0]?.id).toBe("colab-active-nsfw");
    expect(freePresets[0]?.availableNow).toBe(true);
    expect(freePresets[0]?.label).toContain("0 cenzury");

    const quick = listReadyQuickModels();
    const colabQuick = quick.find((q) => q.kind === "colab");
    expect(colabQuick?.badge).toBe("🔓");
    expect(colabQuick?.label).toContain("Colab NSFW");
    expect(colabQuick?.metaTag).toContain("NSFW");

    const veniceQuick = quick.find((q) => q.model === "cognitivecomputations/dolphin-mistral-24b-venice-edition:free");
    expect(veniceQuick).toBeTruthy();

    const paidEuryale = quick.find((q) => q.provider === "openrouter" && /euryale-70b/i.test(q.model));
    if (paidEuryale) {
      expect(paidEuryale.label).toContain("($ kredyty)");
    }

    cfgSpy.mockRestore();
    stSpy.mockRestore();
  });

  it("JARVIS_COLAB_LIVE_PHONE.ipynb zabezpiecza switch_model przed no-op i czyści VRAM przed swapem", () => {
    const nbRaw = fs.readFileSync(path.resolve(__dirname, "..", "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    const nb = JSON.parse(nbRaw) as { cells: Array<{ cell_type: string; source: string[] }> };
    const code = nb.cells.find((c) => c.cell_type === "code")?.source.join("") || "";
    expect(code).toContain('if target_id == runtime["model_id"] and (runtime.get("model") is not None');
    expect(code).toContain('old_m.to("cpu")');
    expect(code).toContain("torch.cuda.ipc_collect()");
    expect(code).toContain('runtime["model_id"] = ""');
  });
});
