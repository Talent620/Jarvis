import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  pickLiveEngine,
  resolveGeminiLiveWsUrl,
  selectLiveVoiceTools,
  LIVE_VOICE_STYLE,
} from "../src/lib/liveVoice";
import {
  createAndInstallDynamicCapability,
  listDynamicCapabilities,
  removeDynamicCapability,
} from "../src/lib/selfCapabilityBuilder";
import { createCustomToolsStore, validatePublicHttpsUrl } from "../live-voice/custom-tools-store.mjs";
import { cleanForSpokenPolish, streamVoiceLlm, resetVoiceLlmCooldowns } from "../live-voice/llm.mjs";
import { createVoiceToolBridge, detectVoiceToolIntent } from "../live-voice/tools.mjs";
import { formatForgeMissionDisplay } from "../src/lib/forgeMissionDisplay";
import { store } from "../src/lib/store";

const tmpFiles: string[] = [];
afterEach(() => {
  resetVoiceLlmCooldowns();
  while (tmpFiles.length) {
    const f = tmpFiles.pop();
    try {
      if (f && fs.existsSync(f)) fs.rmSync(f, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe("Jarvis z Przyszłości — Gemini Live Zero-Leak & Failover", () => {
  it("resolveGeminiLiveWsUrl nigdy nie wysyła uchwytu __jarvis_main_vault__ w query stringu URL", () => {
    const handle = "__jarvis_main_vault__:gemini:0";
    const electronUrl = resolveGeminiLiveWsUrl(handle, { isElectron: true });
    expect(electronUrl).toBe(
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent",
    );
    expect(electronUrl).not.toContain("__jarvis_main_vault__");
    expect(electronUrl).not.toContain("?key=");

    const browserUrl = resolveGeminiLiveWsUrl(handle, { isElectron: false, relayToken: "tok123" });
    expect(browserUrl).toBe("ws://127.0.0.1:3230/ws/gemini-live?token=tok123");
    expect(browserUrl).not.toContain("__jarvis_main_vault__");

    const plainUrl = resolveGeminiLiveWsUrl("AIzaTestLiteralKey", { isElectron: false });
    expect(plainUrl).toContain("?key=AIzaTestLiteralKey");
  });

  it("pickLiveEngine wybiera jarvis-live (:3230) zamiast loop, gdy brak Gemini a serwer lokalny działa", () => {
    expect(
      pickLiveEngine({ geminiKey: "", preference: "auto", jarvisLiveAvailable: true }),
    ).toBe("jarvis-live");
    expect(
      pickLiveEngine({ geminiKey: "", preference: "auto", jarvisLiveAvailable: false }),
    ).toBe("loop");
    expect(
      pickLiveEngine({ geminiKey: "k", preference: "auto", liveAccess: "none", jarvisLiveAvailable: true }),
    ).toBe("jarvis-live");
  });

  it("selectLiveVoiceTools automatycznie wystawia dodane narzędzia custom_* oraz self_add_capability", () => {
    const decls = selectLiveVoiceTools(
      [
        { name: "self_add_capability", description: "Add tool", input_schema: { type: "object" } },
        { name: "custom_marza", description: "Liczy marżę", input_schema: { type: "object" } },
        { name: "unrelated_internal", description: "X", input_schema: { type: "object" } },
      ],
      () => "read",
      { desktop: true },
    );
    expect(decls.map((d) => d.name)).toContain("self_add_capability");
    expect(decls.map((d) => d.name)).toContain("custom_marza");
    expect(decls.map((d) => d.name)).not.toContain("unrelated_internal");
    expect(LIVE_VOICE_STYLE).toMatch(/self_add_capability/);
  });
});

describe("Eliminacja ciszy w live-voice/llm.mjs", () => {
  it("cleanForSpokenPolish usuwa bloki <think> przed TTS", () => {
    expect(cleanForSpokenPolish("<think>tajne obliczenia</think>Cześć, wszystko działa!")).toBe(
      "Cześć, wszystko działa!",
    );
    expect(cleanForSpokenPolish("<think>urwana myśl")).toBe("");
  });

  it("streamVoiceLlm przełącza się na kolejny model, gdy pierwszy zwróci pustą odpowiedź mówioną (tylko <think>)", async () => {
    let calls = 0;
    const res = await streamVoiceLlm({
      messages: [{ role: "user", content: "hej" }],
      profile: { provider: "ollama", model: "cold-model", endpoint: "http://127.0.0.1:11434" },
      customStreamProvider: async ({ onDelta }) => {
        calls += 1;
        if (calls === 1) {
          onDelta("<think>same przemyślenia</think>");
          return { text: "<think>same przemyślenia</think>", outputTokens: 3 };
        }
        onDelta("Wszystko gotowe i działa płynnie.");
        return { text: "Wszystko gotowe i działa płynnie.", outputTokens: 5 };
      },
    });
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(res.fellBack).toBe(true);
    expect(res.text).toContain("Wszystko gotowe");
  });
});

describe("Samorozszerzalne narzędzia + SSRF + Pamięć Króla w Live Voice", () => {
  it("custom-tools-store obsługuje formula, template oraz blokuje SSRF na prywatne adresy w http_json", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-ct-"));
    tmpFiles.push(tmpDir);
    const storePath = path.join(tmpDir, "custom-tools.json");
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ rates: [{ mid: 4.25 }] }), { status: 200 }));
    const cts = createCustomToolsStore({ filePath: storePath, fetchImpl: mockFetch });

    expect(validatePublicHttpsUrl("http://127.0.0.1:3220/api/status/now").ok).toBe(false);
    expect(validatePublicHttpsUrl("https://192.168.1.1/admin").ok).toBe(false);
    expect(validatePublicHttpsUrl("https://169.254.169.254/latest/meta-data").ok).toBe(false);
    expect(validatePublicHttpsUrl("https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json").ok).toBe(true);

    const fRes = await cts.upsert({
      name: "Marża Pro",
      description: "Oblicza marżę procentową",
      mode: "formula",
      formulaExpr: "(cena - koszt) / cena * 100",
      inputs: [
        { name: "cena", description: "Cena sprzedaży" },
        { name: "koszt", description: "Koszt zakupu" },
      ],
    });
    expect(fRes.ok).toBe(true);
    const runF = await cts.run("custom_marza_pro", { cena: 200, koszt: 150 });
    expect(runF.ok).toBe(true);
    expect(runF.value).toBe(25);

    const ssrfRes = await cts.upsert({
      name: "Zły Endpoint",
      description: "Próba SSRF",
      mode: "http_json",
      httpUrl: "https://127.0.0.1:3230/api/session",
    });
    expect(ssrfRes.ok).toBe(false);

    const nbpRes = await cts.upsert({
      name: "Kurs EUR",
      description: "Pobiera kurs EUR z NBP",
      mode: "http_json",
      httpUrl: "https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json",
      jsonPath: "rates.0.mid",
    });
    expect(nbpRes.ok).toBe(true);
    const runNbp = await cts.run("custom_kurs_eur", {});
    expect(runNbp.ok).toBe(true);
    expect(runNbp.output).toContain("4.25");
  });

  it("selfCapabilityBuilder obsługuje tryb http_json i odrzuca SSRF/eval", () => {
    const memStore = new Map<string, string>();
    const prevLs = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
      setItem: (k: string, v: string) => { memStore.set(k, String(v)); },
      removeItem: (k: string) => { memStore.delete(k); },
    };
    try {
      const bad = createAndInstallDynamicCapability({
        name: "SSRF Test",
        description: "Niebezpieczny URL",
        mode: "http_json",
        httpUrl: "https://127.0.0.1/secret",
      });
      expect(bad.ok).toBe(false);

      const good = createAndInstallDynamicCapability({
        name: "Kalkulator VAT Test",
        description: "Liczy brutto z netto",
        mode: "formula",
        formulaExpr: "netto * 1.23",
        inputs: [{ name: "netto", description: "Kwota netto" }],
      });
      expect(good.ok).toBe(true);
      expect(listDynamicCapabilities().some((c) => c.toolName === "custom_kalkulator_vat_test")).toBe(true);
      removeDynamicCapability("custom_kalkulator_vat_test");
    } finally {
      if (prevLs === undefined) delete (globalThis as Record<string, unknown>).localStorage;
      else (globalThis as Record<string, unknown>).localStorage = prevLs;
    }
  });

  it("detectVoiceToolIntent rozpoznaje nowe komendy Króla, Forge Beacon i własnych narzędzi", () => {
    expect(detectVoiceToolIntent("co robi Forge?")?.tool).toBe("forge_beacon_now");
    expect(detectVoiceToolIntent("co o mnie wiesz?")?.tool).toBe("king_what_do_you_know");
    expect(detectVoiceToolIntent("zapamiętaj na zawsze że lubię kawę")?.tool).toBe("king_remember_forever");
    expect(detectVoiceToolIntent("zapomnij o starym projekcie")?.tool).toBe("king_forget");
    expect(detectVoiceToolIntent("stan królestwa")?.tool).toBe("desktop_kingdom_awareness");
    expect(detectVoiceToolIntent("dodaj narzędzie rabat: cena * 0.9")?.tool).toBe("create_custom_tool");
    expect(detectVoiceToolIntent("jakie mam własne narzędzia")?.tool).toBe("list_custom_tools");
    expect(detectVoiceToolIntent("uruchom własne narzędzie custom_rabat 100")?.tool).toBe("run_custom_tool");
  });

  it("voiceToolBridge tworzy i uruchamia własne narzędzie oraz zapisuje w Pamięci Króla", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-tb-"));
    tmpFiles.push(tmpDir);
    const saved = [];
    const bridge = createVoiceToolBridge({
      repoRoot: tmpDir,
      customToolsStore: createCustomToolsStore({ filePath: path.join(tmpDir, "ct.json") }),
      memoryStore: {
        retrieveContext: async () => saved.map((content) => ({ content })),
        rememberForever: (txt) => saved.push(txt),
        forgetByQuery: (q) => {
          const before = saved.length;
          for (let i = saved.length - 1; i >= 0; i--) {
            if (saved[i].toLowerCase().includes(q.toLowerCase())) saved.splice(i, 1);
          }
          return { removed: before - saved.length };
        },
      },
      kingMemoryVault: {
        rememberForever: (txt) => saved.push(`K:${txt}`),
        listFacts: () => saved.map((content) => ({ content })),
        forgetMatching: () => ({ removed: 0 }),
      },
    });
    const rAdd = await bridge.executeSafeTool("create_custom_tool", {
      name: "Netto Brutto",
      description: "Kwota brutto 23%",
      mode: "formula",
      formulaExpr: "x * 1.23",
    });
    expect(rAdd.ok).toBe(true);
    const rRun = await bridge.executeSafeTool("run_custom_tool", { toolName: "custom_netto_brutto", query: "100" });
    expect(rRun.ok).toBe(true);
    expect(rRun.summary).toContain("123");

    const rMem = await bridge.executeSafeTool("king_remember_forever", { text: "lubię krótkie odpowiedzi" });
    expect(rMem.ok).toBe(true);
    const rKnow = await bridge.executeSafeTool("king_what_do_you_know", {});
    expect(rKnow.summary).toContain("lubię krótkie odpowiedzi");
  });

  it("utrzymuje twardą blokadę budżetu 0,00 PLN", () => {
    expect(store.settings.freeMode).toBe(true);
    expect(store.settings.aiMonthlyBudgetUsd).toBe(0);
  });
});

describe("Idealny Forge — czyste tytuły misji i Pakiet 20 Zadań Przyszłości", () => {
  it("formatForgeMissionDisplay chowa wieloakapitowe prompty techniczne i wyodrębnia polski tytuł", () => {
    const raw =
      "[AUTONOMICZNE ULEPSZENIE 0,00 PLN — Kategoria: Odporność AI]\nZADANIE: Diagnoza HTTP 429 z Retry-After\nWYMAGANIE WYKONANIA: edit_file src/lib/errorDoctor.ts";
    const out = formatForgeMissionDisplay(raw);
    expect(out.hasTechnicalPrompt).toBe(true);
    expect(out.titlePl).toBe("Diagnoza HTTP 429 z Retry-After");
    expect(out.categoryPl).toBe("Odporność AI");
    expect(out.technicalPrompt).toContain("edit_file");

    const simple = formatForgeMissionDisplay("Napraw ikonę w pasku zadań");
    expect(simple.hasTechnicalPrompt).toBe(false);
    expect(simple.titlePl).toBe("Napraw ikonę w pasku zadań");
  });

  it("forge/missions-20-future-pack.json zawiera dokładnie 20 atomowych zadań z istniejącymi plikami i testami", () => {
    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
    const packPath = path.join(repoRoot, "forge", "missions-20-future-pack.json");
    const pack = JSON.parse(fs.readFileSync(packPath, "utf8")) as {
      tasks: Array<{ id: string; title: string; prompt: string; targetFiles: string[]; verifyTestFile: string }>;
    };
    expect(pack.tasks).toHaveLength(20);
    const ids = new Set<string>();
    for (const t of pack.tasks) {
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      expect(t.title.length).toBeGreaterThanOrEqual(8);
      expect(t.targetFiles.length).toBeGreaterThanOrEqual(1);
      for (const f of t.targetFiles) {
        expect(fs.existsSync(path.join(repoRoot, f))).toBe(true);
      }
      expect(fs.existsSync(path.join(repoRoot, t.verifyTestFile))).toBe(true);
    }
  });
});
