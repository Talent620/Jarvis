// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askJarvis } from "../src/lib/brain";
import { PROVIDERS } from "../src/lib/providers/registry";
import type { ProviderId } from "../src/lib/providers/types";
import { store } from "../src/lib/store";
import { reportFailure, resetHealth } from "../src/lib/autocore/health";
import {
  _resetSilentBootForTest,
  extractCleanConnectInput,
  looksLikeConnectInput,
  pingActiveBrain,
  runSilentBootAutoHeal,
  unblockConfigurationTraps,
} from "../src/lib/autoSetup";

const emptyKeys = {
  anthropic: "",
  gemini: "",
  groq: "",
  cerebras: "",
  mistral: "",
  openrouter: "",
  nvidia: "",
  github: "",
  modal: "",
};

const origImpls: Record<string, any> = {};
const origFetch = globalThis.fetch;

const FAKE_GEMINI_KEY = ["AIza", "SyDemoKey1234567890123456789012345"].join("");
const FAKE_GROQ_KEY = ["gsk_", "demo123456789012345678901234567890"].join("");
const FAKE_ANTHROPIC_KEY = ["sk-ant-", "api03-valid12345678901234567890"].join("");

describe("Pełna autonomia i gwarancja odpowiedzi modelu (Always Responds + Zero-Friction Config)", () => {
  beforeEach(() => {
    for (const id of Object.keys(PROVIDERS)) origImpls[id] = (PROVIDERS as any)[id].impl;
    resetHealth();
    _resetSilentBootForTest();
    store.setSettings({
      provider: "auto",
      model: "auto",
      keys: { ...emptyKeys },
      modalUrl: "",
      proxyUrl: "",
      ollamaUrl: "",
      webllmEnabled: false,
      onDeviceOnly: false,
      freeMode: false,
      deepThink: false,
      interpreterMode: false,
      expertKnowledge: false,
      webSearch: false,
      councilMode: false,
    });
  });

  afterEach(() => {
    for (const id of Object.keys(PROVIDERS)) (PROVIDERS as any)[id].impl = origImpls[id];
    globalThis.fetch = origFetch;
    resetHealth();
    vi.restoreAllMocks();
  });

  it("przypięty dostawca bez klucza (np. anthropic bez klucza, ale jest groq) NIE crashuje przed failoverem — odpowiada groq", async () => {
    store.setSettings({
      provider: "anthropic",
      model: "auto",
      keys: { ...emptyKeys, groq: FAKE_GROQ_KEY },
    });
    (PROVIDERS.groq as any).impl = async () => ({ text: "Odpowiedź z zapasowego Groq", tools: [] });

    const r = await askJarvis([{ role: "user", content: "Cześć, sprawdź działanie" }]);
    expect(r.text).toBe("Odpowiedź z zapasowego Groq");
    expect(r.via).toBe("groq");
  });

  it("freeMode=true z przypiętym płatnym dostawcą (modal/anthropic), gdy istnieje darmowy klucz (gemini) → odpowiada gemini zamiast błędu", async () => {
    store.setSettings({
      provider: "anthropic",
      freeMode: true,
      keys: { ...emptyKeys, anthropic: FAKE_ANTHROPIC_KEY, gemini: FAKE_GEMINI_KEY },
    });
    (PROVIDERS.gemini as any).impl = async () => ({ text: "Darmowy Gemini działa", tools: [] });

    const r = await askJarvis([{ role: "user", content: "Hej!" }]);
    expect(r.text).toBe("Darmowy Gemini działa");
    expect(r.via).toBe("gemini");
  });

  it("nieaktualny/usunięty ID modelu u dostawcy (model_not_found) → auto-naprawa na defaultModel tego samego dostawcy", async () => {
    store.setSettings({
      provider: "groq",
      model: "stary-usuniety-model-v0",
      keys: { ...emptyKeys, groq: FAKE_GROQ_KEY },
    });
    const triedModels: string[] = [];
    (PROVIDERS.groq as any).impl = async (ctx: any) => {
      triedModels.push(ctx.model);
      if (ctx.model === "stary-usuniety-model-v0") {
        throw new Error("404 model_not_found: stary-usuniety-model-v0 does not exist");
      }
      return { text: "Auto-naprawiono model!", tools: [] };
    };

    const r = await askJarvis([{ role: "user", content: "Test" }]);
    expect(r.text).toBe("Auto-naprawiono model!");
    expect(triedModels[0]).toBe("stary-usuniety-model-v0");
    expect(triedModels[1]).toBe(PROVIDERS.groq.defaultModel);
    expect(r.fellBack).toBe(false);
  });

  it("martwy tunel Colab/Cloudflare (530 / HTML / pusta odpowiedź) płynnie przełącza na działający model zapasowy", async () => {
    store.setSettings({
      provider: "modal",
      modalUrl: "https://dead-colab.trycloudflare.com/v1",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      keys: { ...emptyKeys, modal: "colab_tok_123", groq: FAKE_GROQ_KEY },
    });
    (PROVIDERS.modal as any).impl = async () => {
      throw new Error("HTTP 530 Cloudflare Tunnel error: <!DOCTYPE html> Origin is unreachable");
    };
    (PROVIDERS.groq as any).impl = async () => ({ text: "Przełączono bezszwowo na Groq!", tools: [] });

    const r1 = await askJarvis([{ role: "user", content: "Napisz cześć" }]);
    expect(r1.text).toBe("Przełączono bezszwowo na Groq!");
    expect(r1.via).toBe("groq");
    expect(r1.fellBack).toBe(true);

    // Pusta odpowiedź pierwszego modelu również przełącza na zapasowy
    (PROVIDERS.modal as any).impl = async () => ({ text: "   ", tools: [] });
    const r2 = await askJarvis([{ role: "user", content: "Napisz cześć ponownie" }]);
    expect(r2.text).toBe("Przełączono bezszwowo na Groq!");
    expect(r2.via).toBe("groq");
  });

  it("deska ratunku cooldown: gdy jedyny klucz był w czasowym cooldownie, wykonuje 1 żywą próbę ratunkową zamiast odmawiać", async () => {
    const k = FAKE_GROQ_KEY;
    store.setSettings({
      provider: "groq",
      keys: { ...emptyKeys, groq: k },
    });
    // Wprowadź klucz w cooldown AutoCore
    for (let i = 0; i < 4; i++) {
      reportFailure("groq" as ProviderId, PROVIDERS.groq.defaultModel, k, new Error("429 rate limit exceeded"));
    }
    (PROVIDERS.groq as any).impl = async () => ({ text: "Odzyskano po cooldownie!", tools: [] });

    const r = await askJarvis([{ role: "user", content: "Czy żyjesz?" }]);
    expect(r.text).toBe("Odzyskano po cooldownie!");
    expect(r.via).toBe("groq");
  });

  it("extractCleanConnectInput i looksLikeConnectInput czyszczą brudne wklejki (KEY=, Bearer, cudzysłowy, goły port) i ignorują zwykły czat", () => {
    const rawGem = `export GEMINI_API_KEY="${FAKE_GEMINI_KEY}"`;
    expect(extractCleanConnectInput(rawGem)).toBe(FAKE_GEMINI_KEY);
    expect(looksLikeConnectInput(rawGem)).toBe(true);

    const rawGroq = `Authorization: Bearer ${FAKE_GROQ_KEY}`;
    expect(extractCleanConnectInput(rawGroq)).toBe(FAKE_GROQ_KEY);
    expect(looksLikeConnectInput(rawGroq)).toBe(true);

    expect(extractCleanConnectInput("127.0.0.1:11434")).toBe("http://127.0.0.1:11434");
    expect(looksLikeConnectInput("127.0.0.1:11434")).toBe(true);
    expect(looksLikeConnectInput("jarvis-colab://abc.trycloudflare.com?token=tok123")).toBe(true);

    expect(looksLikeConnectInput("Hej JARVIS, wytłumacz mi działanie tranzystora MOSFET")).toBe(false);
    expect(looksLikeConnectInput("Jak ustawić klucz API?")).toBe(false);
  });

  it("unblockConfigurationTraps, runSilentBootAutoHeal i pingActiveBrain usuwają pułapki i potwierdzają żywą odpowiedź", async () => {
    store.setSettings({
      provider: "modal",
      modalUrl: "https://expired-colab.trycloudflare.com/v1",
      keys: { ...emptyKeys, modal: "old_tok", groq: FAKE_GROQ_KEY },
      freeMode: false,
      onDeviceOnly: false,
    });
    // Symuluj wygasły Colab na starcie aplikacji → boot auto-heal przełącza cicho na Auto
    globalThis.fetch = vi.fn(async () => new Response("tunnel expired", { status: 530 })) as typeof fetch;
    await runSilentBootAutoHeal();
    expect(store.settings.provider).toBe("auto");

    // Pułapka freeMode blokująca jedyny płatny klucz (Anthropic) → unblockConfigurationTraps zdejmuje blokadę
    store.setSettings({
      provider: "gemini", // brak klucza gemini
      freeMode: true,
      onDeviceOnly: true,
      keys: { ...emptyKeys, anthropic: FAKE_ANTHROPIC_KEY },
    });
    const fixes = unblockConfigurationTraps({ respectOnDevicePrivacy: false });
    expect(fixes.length).toBeGreaterThanOrEqual(2);
    expect(store.settings.provider).toBe("auto");
    expect(store.settings.freeMode).toBe(false);
    expect(store.settings.onDeviceOnly).toBe(false);

    // 1-klik pingActiveBrain potwierdza odpowiedź z czasem w ms
    (PROVIDERS.anthropic as any).impl = async () => ({ text: "OK", tools: [] });
    const ping = await pingActiveBrain(5000);
    expect(ping.ok).toBe(true);
    expect(ping.provider).toBe("anthropic");
    expect(ping.message).toContain("✅ Model odpowiedział");
  });
});
