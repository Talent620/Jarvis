import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isIncognitoActive,
  setIncognitoActive,
  subscribeIncognito,
  toggleIncognitoActive,
} from "../src/lib/incognitoSession";
import { autoCaptureLiveMemoryFact } from "../src/lib/liveConversationIntelligence";
import { enableOneClickUnfilteredFreeMode, listFreeModelPresets } from "../src/lib/modelHub";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { parseLiveIncognitoCommand } from "../live-voice/server.mjs";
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
});
