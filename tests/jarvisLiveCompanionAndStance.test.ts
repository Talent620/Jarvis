import { describe, expect, it } from "vitest";
import { buildStanceSystemDirective, parseVoiceStanceOverride } from "../src/lib/voiceStance";
import { buildLiveConversationPrompt } from "../src/lib/liveConversationIntelligence";
import { extractRichConversationalMemories } from "../src/lib/jarvisCharacterEngine";
import { parseLiveStanceOverride } from "../live-voice/server.mjs";
import { extractSelectiveFacts } from "../live-voice/memory.mjs";
import { buildVoiceTurnPrompt } from "../live-voice/llm.mjs";

describe("JARVIS Live 8.0 — Swobodna rozmowa, długi kontekst, pamięć i tryb Tylko Działaj", () => {
  it("parseVoiceStanceOverride oraz parseLiveStanceOverride przełączają między dyskusją a natychmiastowym wykonaniem", () => {
    for (const fn of [parseVoiceStanceOverride, parseLiveStanceOverride]) {
      const r1 = fn("przestań dyskutować, tylko otwórz zadania");
      expect(r1.switchedTo).toBe("execute_now");
      expect(r1.pureSwitch).toBe(false);
      expect(r1.strippedCommand).toBe("otwórz zadania");

      const r2 = fn("koniec gadania, zrób to teraz");
      expect(r2.switchedTo).toBe("execute_now");
      expect(r2.pureSwitch).toBe(false);
      expect(r2.strippedCommand).toBe("zrób to teraz");

      const r3 = fn("przestań dyskutować");
      expect(r3.switchedTo).toBe("execute_now");
      expect(r3.pureSwitch).toBe(true);

      const r4 = fn("pogadajmy na luzie");
      expect(r4.switchedTo).toBe("companion_debate");
      expect(r4.pureSwitch).toBe(true);

      const r5 = fn("podyskutujmy o kosmosie");
      expect(r5.switchedTo).toBe("companion_debate");
      expect(r5.pureSwitch).toBe(false);
      expect(r5.strippedCommand).toContain("o kosmosie");

      const r6 = fn("jaka jest dzisiaj pogoda w Gdańsku");
      expect(r6.switchedTo).toBeNull();
    }
  });

  it("rozszerzona ekstrakcja pamięci zapamiętuje luźne wątki, ale blokuje szum i sekrety", () => {
    const factsInterest = extractSelectiveFacts("Interesuję się astronomią i ostatnio oglądam filmy sci-fi");
    expect(factsInterest.some((f) => f.category === "interest")).toBe(true);

    const factsOpinion = extractSelectiveFacts("Moim zdaniem lokalne modele AI wygrają w codziennej pracy");
    expect(factsOpinion.some((f) => f.category === "opinion")).toBe(true);

    const factsPersonal = extractSelectiveFacts("Mieszkam w Gdańsku i planuję zbudować mały serwer domowy");
    expect(factsPersonal.some((f) => f.category === "personal")).toBe(true);

    expect(extractSelectiveFacts("ok")).toEqual([]);
    expect(extractSelectiveFacts("cześć")).toEqual([]);
    expect(extractSelectiveFacts("Moje hasło to SuperTajneHaslo123!")).toEqual([]);

    const rich = extractRichConversationalMemories("Ostatnio czytam świetną książkę o psychologii nawyków");
    expect(rich.some((m) => m.key === "zainteresowanie")).toBe(true);
    expect(extractRichConversationalMemories("Mój klucz API to nvapi-" + "x".repeat(40))).toEqual([]);
  });

  it("buildVoiceTurnPrompt zachowuje długi kontekst i wstrzykuje odpowiednią dyrektywę stance", () => {
    const longSummary = "S".repeat(820);
    const longRag = "R".repeat(1200);
    const debatePrompt = buildVoiceTurnPrompt({
      userText: "Co sądzisz o przyszłości AI?",
      mode: "SMART",
      summaryBlock: longSummary,
      ragBlock: longRag,
      stance: "companion_debate",
    });
    expect(debatePrompt).toContain("SWOBODNA ROZMOWA I DYSKUSJA");
    expect(debatePrompt).toContain("S".repeat(700));
    expect(debatePrompt).toContain("R".repeat(1100));

    const execPrompt = buildVoiceTurnPrompt({
      userText: "otwórz zadania",
      mode: "FAST",
      summaryBlock: longSummary,
      ragBlock: longRag,
      stance: "execute_now",
    });
    expect(execPrompt).toContain("WYKONANIE NATYCHMIAST");
    expect(execPrompt).toContain("zero dyskusji");
  });

  it("buildLiveConversationPrompt i buildStanceSystemDirective wspierają oba tryby", () => {
    const debate = buildLiveConversationPrompt({ persona: "natural", stance: "companion_debate" });
    expect(debate).toContain("COMPANION_DEBATE");
    expect(debate).toContain("ZERO moralizowania");

    const exec = buildLiveConversationPrompt({ persona: "natural", stance: "execute_now" });
    expect(exec).toContain("EXECUTE_NOW");
    expect(buildStanceSystemDirective("execute_now")).toContain("ZERO DYSKUSJI");
  });
});
