import { describe, expect, it } from "vitest";
import {
  detectMalformedOrUnknownToolCall,
  extractInlineToolCallsFromText,
  pickBestLocalOllamaModel,
  stripThinkingTags,
} from "../forge/providers.mjs";
import { validateWorktreeSafety } from "../forge/guardrail-prompts.mjs";

describe("Odporność parserów i walidatora Worktree w Forge", () => {
  it("usuwa bloki <think> oraz wyciąga poprawne inline tool_calls", () => {
    expect(stripThinkingTags("<think>analiza</think>Gotowe")).toBe("Gotowe");
    const tools = [{ name: "read_file", description: "czyta plik", parameters: {} }];
    const calls = extractInlineToolCallsFromText(
      '<tool_call>{"name":"read_file","arguments":{"path":"src/index.ts"}}</tool_call>',
      tools,
    );
    expect(calls.length).toBe(1);
    expect(calls[0].name).toBe("read_file");
  });

  it("stripThinkingTags — obsługa pustych, zagnieżdżonych i niepełnych tagów <think>", () => {
    // Pusty blok <think></think> — powinien zostać usunięty, zostaje tylko tekst
    expect(stripThinkingTags("<think></think>Wynik")).toBe("Wynik");

    // Sam pusty tag bez treści — usuwany
    expect(stripThinkingTags("<think></think>")).toBe("");

    // Case-insensitive — <THINK>...</THINK>
    expect(stripThinkingTags("<THINK>myśl</THINK>OK")).toBe("OK");

    // Wiele bloków <think> — wszystkie usuwane
    expect(stripThinkingTags("<think>a</think>środek<think>b</think>konec")).toBe("środekkonec");

    // Zagnieżdżony domknięty tag — regex nieliniowy usunie od pierwszego <think> do pierwszego </think>
    expect(stripThinkingTags("<think>wewnętrzny<think>zagnieżdżony</think>tekst</think>")).toBe("tekst</think>");

    // Niepełny tag — brak </think>, regex nie dopasuje, tekst zostaje nietknięty
    expect(stripThinkingTags("<think>otwarty bez domknięcia")).toBe("<think>otwarty bez domknięcia");

    // Niepełny tag — tylko otwierający <think> na końcu
    expect(stripThinkingTags("poprzedni<think")).toBe("poprzedni<think");

    // null i undefined — zwraca pusty string
    expect(stripThinkingTags(null)).toBe("");
    expect(stripThinkingTags(undefined)).toBe("");

    // Sam tekst bez tagów — zwracany bez zmian (po trim)
    expect(stripThinkingTags("  zwykły tekst  ")).toBe("zwykły tekst");

    // Wielolinijkowa treść wewnątrz <think>...</think>
    expect(stripThinkingTags("<think>linia1\nlinia2\nlinia3</think>final")).toBe("final");

    // Tagi z białymi znakami wokół treści
    expect(stripThinkingTags("<think>   </think>treść")).toBe("treść");
  });

  it("wykrywa nieznane narzędzie i dobiera bezpieczny model Ollama pod 8 GB RAM", () => {
    const tools = [{ name: "read_file", description: "czyta plik", parameters: {} }];
    const det = detectMalformedOrUnknownToolCall('{"name":"nonexistent_tool","arguments":{}}', tools);
    expect(det.kind).toBe("unknown_tool");
    const best = pickBestLocalOllamaModel(
      ["llama3:70b", "qwen2.5-coder:7b", "qwen2.5-coder:3b"],
      "developer",
      { totalRamGb: 8, freeRamGb: 4, cpuCores: 4 },
    );
    expect(best).not.toBe("llama3:70b");
    expect(typeof validateWorktreeSafety).toBe("function");
  });
});
