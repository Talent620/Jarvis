// @vitest-environment jsdom
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  diagnoseError,
  executeRemedyAction,
  formatAgentErrorRecovery,
  formatErrorWithSolution,
} from "../src/lib/errorDoctor";
import ErrorRemedyCard from "../src/components/ErrorRemedyCard";
import {
  analyzeQueryEpistemics,
  buildDeepThinkingBlock,
  detectCognitiveTraps,
  extractHardConstraints,
} from "../src/lib/deepThinking";
import { KNOWLEDGE, retrieveKnowledgeItems } from "../src/lib/knowledge";
import { askJarvis, compactHistoryForOverflow, systemPrompt } from "../src/lib/brain";
import { PROVIDERS } from "../src/lib/providers/registry";
import { runTool, toolDefs } from "../src/lib/tools";
import { grantOutboundScope, isClassified, setConsentHandler } from "../src/lib/permissions";
import { initPlugins } from "../src/plugins";
import { store } from "../src/lib/store";

const noKeys = {
  modal: "",
  anthropic: "",
  gemini: "",
  groq: "",
  cerebras: "",
  mistral: "",
  cohere: "",
  openrouter: "",
  nvidia: "",
  github: "",
};

const origImpls: Record<string, unknown> = {};

beforeEach(() => {
  for (const id of Object.keys(PROVIDERS)) {
    origImpls[id] = (PROVIDERS as Record<string, { impl: unknown }>)[id].impl;
  }
  store.setSettings({
    provider: "auto",
    model: "auto",
    keys: { ...noKeys },
    onDeviceOnly: false,
    freeMode: false,
    deepThink: false,
    interpreterMode: false,
    expertKnowledge: true,
    webSearch: false,
    councilMode: false,
    ollamaUrl: "",
  });
  setConsentHandler(async () => ({ allow: true, remember: false }));
  grantOutboundScope("*");
});

afterEach(() => {
  for (const id of Object.keys(PROVIDERS)) {
    (PROVIDERS as Record<string, { impl: unknown }>)[id].impl = origImpls[id];
  }
  setConsentHandler(null);
});

describe("Uniwersalny Doktor Błędów (errorDoctor.ts & ErrorRemedyCard.tsx)", () => {
  it("każda klasa błędu dostaje diagnozę, rozwiązanie, kroki oraz instrukcję dla agenta bez wycieku sekretów", () => {
    const ollama = diagnoseError("Failed to connect to http://127.0.0.1:11434/api/chat (ECONNREFUSED)");
    expect(ollama.code).toBe("ollama_unreachable");
    expect(ollama.solution).toMatch(/Ollama|chmur/i);
    expect(ollama.commands).toContain("OLLAMA_ORIGINS=* ollama serve");

    const fakeKey = "AIza" + "FakeTestKeyForRedactionCheck123456";
    const geminiSecret = diagnoseError(`API key not valid: ${fakeKey}`);
    expect(geminiSecret.code).toBe("ai_gemini_auth");
    expect(geminiSecret.cause).not.toContain(fakeKey);
    expect(geminiSecret.solution).toMatch(/Google AI Studio|AIza/i);

    const overflow = diagnoseError("HTTP 413: This model's maximum context length is 8192 tokens");
    expect(overflow.code).toBe("ai_context_overflow");
    expect(overflow.actions.some((a) => a.id === "trim_and_retry")).toBe(true);

    const forge = diagnoseError("Lokalny serwer JARVIS Forge nie odpowiada na 127.0.0.1:3220 (ECONNREFUSED)");
    expect(forge.code).toBe("forge_unreachable");
    expect(forge.commands).toContain("npm run forge:server");

    const siteOs = diagnoseError("Site OS 127.0.0.1:3210 failed to fetch");
    expect(siteOs.code).toBe("siteos_unreachable");

    const onDev = diagnoseError("Tryb on-device jest włączony — narzędzie sieciowe zostało zablokowane");
    expect(onDev.code).toBe("ai_on_device_blocked");

    // Gwarancja: nawet zupełnie nieznany błąd ma natychmiastowe rozwiązanie i akcje naprawcze!
    const unknown = diagnoseError("Tajemnicza anomalia kwantowa podsystemu X-99");
    expect(unknown.code).toBe("general_recoverable");
    expect(unknown.solution.length).toBeGreaterThan(15);
    expect(unknown.steps.length).toBeGreaterThanOrEqual(2);
    expect(unknown.actions.some((a) => a.id === "auto_heal")).toBe(true);

    const formatted = formatErrorWithSolution("429 rate limit exceeded");
    expect(formatted).toContain("💡 Rozwiązanie:");
    expect(formatErrorWithSolution(formatted)).toBe(formatted); // idempotentne

    const agentHint = formatAgentErrorRecovery("salesos_sync", "Sales OS URL missing");
    expect(agentHint).toMatch(/^Błąd narzędzia salesos_sync:/);
    expect(agentHint).toContain("💡 Rozwiązanie:");
    expect(agentHint).toContain("🧭 Wskazówka dla JARVIS-a:");
  });

  it("akcje naprawcze 1-kliknięciem realnie naprawiają stan aplikacji i bufory pamięci", async () => {
    store.setSettings({ onDeviceOnly: true, freeMode: false, voiceMode: "elevenlabs" });
    await executeRemedyAction("disable_on_device");
    expect(store.settings.onDeviceOnly).toBe(false);

    await executeRemedyAction("enable_free_mode");
    expect(store.settings.freeMode).toBe(true);
    expect(store.settings.provider).toBe("auto");

    await executeRemedyAction("switch_system_voice");
    expect(store.settings.voiceMode).toBe("system");

    localStorage.setItem("cache:test_stale_entry", "12345");
    const cleanMsg = await executeRemedyAction("free_storage_space");
    expect(localStorage.getItem("cache:test_stale_entry")).toBeNull();
    expect(cleanMsg).toMatch(/Oczyszczono/);
  });

  it("komponent ErrorRemedyCard wyświetla diagnozę i uruchamia akcję trim_and_retry po kliknięciu", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let trimmedAndRetried = false;

    flushSync(() => {
      root.render(
        React.createElement(ErrorRemedyCard, {
          errorText: "⚠ HTTP 413: context_length_exceeded — prompt is too long",
          onTrimAndRetry: () => {
            trimmedAndRetried = true;
          },
        }),
      );
    });

    expect(container.textContent).toContain("🩺 Diagnoza:");
    expect(container.textContent).toContain("💡 Rozwiązanie:");
    const trimBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      (b.textContent || "").includes("Skróć kontekst i ponów"),
    );
    expect(trimBtn).toBeTruthy();

    await flushSync(async () => {
      trimBtn!.click();
    });
    expect(trimmedAndRetried).toBe(true);

    root.unmount();
    container.remove();
  });
});

describe("Samonaprawa w locie w brain.ts (413 Context Overflow & Unsupported Tools)", () => {
  it("automatycznie ponawia zapytanie bez narzędzi, gdy model zgłosi brak wsparcia tools", async () => {
    store.setSettings({ keys: { ...noKeys, groq: "gsk_test_key" }, provider: "groq", model: "custom-no-tools" });
    let calls = 0;
    (PROVIDERS.groq as unknown as { impl: (ctx: { tools: unknown[] }) => Promise<{ text: string; tools: string[] }> }).impl = async (ctx) => {
      calls++;
      if (ctx.tools.length > 0) {
        throw new Error("400 Bad Request: model custom-no-tools does not support tools");
      }
      return { text: "Odpowiedź po automatycznym wyłączeniu tools!", tools: [] };
    };

    const reply = await askJarvis([{ role: "user", content: "Oblicz mi podatek VAT i wyjaśnij zasadę" }]);
    expect(calls).toBe(2);
    expect(reply.text).toBe("Odpowiedź po automatycznym wyłączeniu tools!");
  });

  it("automatycznie kompresuje długą historię rozmowy po błędzie 413 / context_length_exceeded i kończy sukcesem", async () => {
    store.setSettings({ keys: { ...noKeys, groq: "gsk_test_key" }, provider: "groq", model: "llama-small-ctx" });
    const longHistory = [
      { role: "user" as const, content: "Pierwsza stara wiadomość o projekcie Alfa" },
      { role: "assistant" as const, content: "Rozumiem założenia projektu Alfa." },
      { role: "user" as const, content: "Druga stara wiadomość o budżecie 50 tys. zł" },
      { role: "assistant" as const, content: "Zapisałem budżet." },
      { role: "user" as const, content: "Trzecia wiadomość o harmonogramie wdrożenia" },
      { role: "assistant" as const, content: "Harmonogram przyjęty." },
      { role: "user" as const, content: "Podsumuj teraz nasz plan w jednym zdaniu" },
    ];

    let calls = 0;
    (PROVIDERS.groq as unknown as { impl: (ctx: { history: { content: string }[] }) => Promise<{ text: string; tools: string[] }> }).impl = async (ctx) => {
      calls++;
      if (calls === 1) {
        expect(ctx.history.length).toBe(7);
        throw new Error("HTTP 413: Request too large — context_length_exceeded");
      }
      expect(ctx.history[0].content).toContain("Skrót wcześniejszej rozmowy");
      return { text: "Skondensowane podsumowanie planu Alfa.", tools: [] };
    };

    const reply = await askJarvis(longHistory);
    expect(calls).toBe(2);
    expect(reply.text).toBe("Skondensowane podsumowanie planu Alfa.");
    expect(compactHistoryForOverflow([{ role: "user", content: "krótko" }])).toBeNull();
  });
});

describe("Silnik Głębokiej Mądrości (deepThinking.ts) i 65 Modeli Mentalnych (knowledge.ts)", () => {
  it("baza wiedzy zawiera co najmniej 65 unikalnych modeli mentalnych", () => {
    expect(KNOWLEDGE.length).toBeGreaterThanOrEqual(65);
    const titles = new Set(KNOWLEDGE.map((k) => k.title));
    expect(titles.size).toBe(KNOWLEDGE.length);
    const arch = retrieveKnowledgeItems("refaktor starego kodu i architektura systemu", 4);
    expect(arch.some((m) => /Chestertona|Galla|Conwaya/i.test(m.title))).toBe(true);
  });

  it("dobiera właściwe soczewki poznawcze, wykrywa pułapki myślenia i wyłuskuje twarde ograniczenia", () => {
    const q =
      "Czy lepiej rzucić studia czy zostać, skoro już tyle czasu poświęciłem? Odpowiedz w 3 punktach bez lania wody, budżet 2000 zł.";
    const ep = analyzeQueryEpistemics(q);
    expect(ep.traps.map((t) => t.id)).toContain("false_dichotomy");
    expect(ep.traps.map((t) => t.id)).toContain("sunk_cost");
    expect(ep.hardConstraints.some((c) => c.includes("bez lania wody"))).toBe(true);
    expect(ep.hardConstraints.some((c) => c.includes("2000 zł"))).toBe(true);
    expect(ep.hardConstraints.some((c) => c.includes("w 3 punktach"))).toBe(true);

    // Idiom „bez sensu” nie jest traktowany jako zakaz narzędziowy
    expect(extractHardConstraints("To jest zupełnie bez sensu i bez powodu")).toEqual([]);

    // Zagadka matematyczna uruchamia ostrzeżenie przed odruchem Systemu 1
    const riddle = detectCognitiveTraps("Kij i piłka razem kosztują 1,10 zł. Kij jest droższy o 1 zł. Ile kosztuje piłka?");
    expect(riddle.map((t) => t.id)).toContain("logic_or_math_riddle");

    // Wstrzyknięcie do systemPrompt w trybie tekstowym vs brak narzutu w trybie głosowym
    const promptTxt = systemPrompt({ userText: "Prześwietl tę umowę pod kątem kary umownej", voiceMode: false });
    expect(promptTxt).toContain("Audytor Umów i Ryzyka Asymetrycznego");
    expect(buildDeepThinkingBlock("Prześwietl tę umowę", { voiceMode: true })).toBe("");
  });
});

describe("Arsenał 11 Narzędzi Polimatycznych i Wbudowanych Wtyczek", () => {
  it("każde narzędzie w toolDefs (łącznie po initPlugins) ma jawną klasyfikację uprawnień", () => {
    initPlugins();
    const unclassified = toolDefs.map((d) => d.name).filter((n) => !isClassified(n) && !n.startsWith("pomodoro_"));
    expect(unclassified).toEqual([]);
  });

  it("diagnose_and_fix_error analizuje stack trace i zwraca przyczynę oraz komendy", async () => {
    const out = await runTool("diagnose_and_fix_error", {
      error: "TypeError: Cannot read properties of undefined (reading 'map')\n    at renderList (src/components/List.tsx:42:18)",
    });
    expect(out).toContain("code_syntax_or_type");
    expect(out).toContain("src/components/List.tsx:42:18");
    expect(out).toContain("npx tsc -b");
  });

  it("decision_matrix liczy oceny ważone i Wartość Oczekiwaną (EV)", async () => {
    const out = await runTool("decision_matrix", {
      goal: "Wybór strategii produktu",
      criteria: [
        { name: "zysk", weight: 3 },
        { name: "szybkosc", weight: 2 },
      ],
      options: [
        { name: "Wariant SaaS B2B", scores: { zysk: 9, szybkosc: 8 }, probability: 0.7, upside: 100000, downside: 10000 },
        { name: "Wariant Konsumencki", scores: { zysk: 6, szybkosc: 4 }, probability: 0.3, upside: 80000, downside: 30000 },
      ],
    });
    expect(out).toContain("Rekomendacja: **Wariant SaaS B2B**");
    expect(out).toContain("Wartość oczekiwana EV:");
  });

  it("financial_calculator precyzyjnie liczy procent składany, nadpłatę kredytu oraz VAT/marżę/Break-Even", async () => {
    const comp = await runTool("financial_calculator", {
      mode: "compound",
      initial: 10000,
      monthly: 1000,
      annualRatePct: 8,
      years: 10,
      inflationPct: 3,
    });
    expect(comp).toContain("Procent Składany");
    expect(comp).toContain("podatku Belki");

    const loan = await runTool("financial_calculator", {
      mode: "loan",
      principal: 300000,
      annualRatePct: 7.2,
      years: 20,
      extraMonthlyPayment: 500,
    });
    expect(loan).toContain("Rata równa");
    expect(loan).toContain("oszczędność");

    const vat = await runTool("financial_calculator", {
      mode: "vat_b2b",
      amount: 1230,
      amountType: "brutto",
      vatRatePct: 23,
      unitCost: 600,
      fixedCosts: 4000,
    });
    expect(vat).toContain("1000,00 PLN");
    expect(vat).toContain("Marża: **40.00%**");
    expect(vat).toContain("Break-Even");
    expect(vat).toContain("**10 szt./klientów**");
  });

  it("unit_and_time_converter przelicza jednostki fizyczne, temperaturę, transfer i dni robocze", async () => {
    expect(await runTool("unit_and_time_converter", { value: 100, from: "c", to: "f" })).toContain("212");
    expect(await runTool("unit_and_time_converter", { value: 36, from: "kmh", to: "ms" })).toContain("10 ms");
    expect(await runTool("unit_and_time_converter", { value: 10, from: "gb", to: "mb", speedMbps: 1000 })).toContain("10240");
    expect(await runTool("unit_and_time_converter", { dateA: "2026-03-02", dateB: "2026-03-09" })).toContain("5 dni roboczych");
    expect(await runTool("unit_and_time_converter", { toTz: "Asia/Tokyo", isoTime: "2026-06-01T12:00:00Z" })).toContain("Asia/Tokyo");
  });

  it("data_swiss_knife weryfikuje NIP, REGON, PESEL, IBAN, naprawia JSON i liczy statystykę", async () => {
    expect(await runTool("data_swiss_knife", { operation: "nip", data: "526-104-08-28" })).toContain("✅ NIP **5261040828** jest poprawny");
    expect(await runTool("data_swiss_knife", { operation: "nip", data: "526-104-08-29" })).toContain("❌ NIP");
    expect(await runTool("data_swiss_knife", { operation: "regon", data: "123456785" })).toContain("✅ REGON");
    expect(await runTool("data_swiss_knife", { operation: "pesel", data: "44051401359" })).toContain("1944-05-14");
    expect(await runTool("data_swiss_knife", { operation: "iban", data: "PL61 1090 1014 0000 0712 1981 2874" })).toContain("MOD-97 OK");

    const repaired = await runTool("data_swiss_knife", {
      operation: "json_repair",
      data: "```json\n{\"a\": 1, \"b\": [10, 20,],}\n```",
    });
    expect(repaired).toContain("✅ JSON poprawny");

    const stats = await runTool("data_swiss_knife", { operation: "stats", numbers: [10, 20, 30, 40, 50] });
    expect(stats).toContain("Średnia: **30**");
    expect(stats).toContain("Mediana: **30**");
  });

  it("dev_codec_inspector dekoduje JWT, liczy SHA-256, koduje Base64 UTF-8, wyjaśnia Cron i testuje Regex", async () => {
    const b64 = await runTool("dev_codec_inspector", { operation: "base64_encode", text: "Zażółć gęślą jaźń" });
    const encodedMatch = b64.match(/`([^`]+)`/);
    expect(encodedMatch).toBeTruthy();
    const decoded = await runTool("dev_codec_inspector", { operation: "base64_decode", text: encodedMatch![1] });
    expect(decoded).toContain("Zażółć gęślą jaźń");

    const sha = await runTool("dev_codec_inspector", { operation: "sha256", text: "abc" });
    expect(sha).toContain("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    const fakeJwt = `${btoa('{"alg":"HS256"}')}.${btoa('{"sub":"user_1","exp":4102444800}')}.sig`;
    const jwtOut = await runTool("dev_codec_inspector", { operation: "jwt_decode", text: fakeJwt });
    expect(jwtOut).toContain("✅ AKTYWNY");
    expect(jwtOut).toContain("user_1");

    const cron = await runTool("dev_codec_inspector", { operation: "cron_explain", text: "*/15 9-17 * * 1-5" });
    expect(cron).toContain("co 15");
    expect(cron).toContain("zakres 9-17");

    const rx = await runTool("dev_codec_inspector", {
      operation: "regex_test",
      pattern: "([A-Z]+)-(\\d+)",
      sample: "Zadania PROJ-42 oraz PROJ-99 gotowe",
    });
    expect(rx).toContain("PROJ-42");
    expect(rx).toContain("PROJ-99");
  });

  it("text_intelligence wykrywa pułapki w umowie, a negotiation_playbook, feynman_tutor i wtyczki działają end-to-end", async () => {
    const contract = await runTool("text_intelligence", {
      mode: "contract_audit",
      text: "Wykonawca odpowiada w pełnej wysokości za utracone korzyści. Umowa ulega automatycznemu przedłużeniu na kolejne 24 miesiące. Prawa autorskie przechodzą z chwilą przekazania utworu, a termin płatności wynosi 60 dni od faktury.",
    });
    expect(contract).toContain("🚩 Wykryto **4** potencjalne pułapki umowne");
    expect(contract).toContain("utracone korzyści");

    const neg = await runTool("negotiation_playbook", {
      role: "seller",
      targetPrice: 15000,
      walkAwayPrice: 12000,
      counterpartyOffer: 10500,
      batna: "Drugi klient w kolejce na przyszły tydzień",
    });
    expect(neg).toContain("poza Twoim progiem");
    expect(neg).toContain("Kotwica otwarcia");

    const beforeCards = (store.data.flashcards || []).length;
    const feynman = await runTool("feynman_tutor", { topic: " transformata Fouriera ", saveFlashcards: true });
    expect(feynman).toContain("Zapisano 2 fiszki");
    expect((store.data.flashcards || []).length).toBe(beforeCards + 2);

    initPlugins();
    const beforeTasks = (store.data.tasks || []).length;
    const cl = await runTool("checklists_apply", { template: "wdrozenie", prefix: "v5" });
    expect(cl).toContain("Dodano 5 zadań");
    expect((store.data.tasks || []).length).toBe(beforeTasks + 5);

    const bio = await runTool("biorhythm_pulse", { wakeTime: "06:30", sleepTime: "22:30", weightKg: 80 });
    expect(bio).toContain("13:30"); // limit ostatniej kawy 9h przed 22:30
    expect(bio).toContain("2.80 L");
  });
});
