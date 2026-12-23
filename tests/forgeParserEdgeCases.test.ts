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

  it('parsuje wiele obiektów JSON linia po linii bez zewnętrznej tablicy', () => {
    const ndjson = `
      {"name": "obj1", "value": 10}
      {"name": "obj2", "value": 20}
      {"name": "obj3", "value": 30}
    `;

    const parsed = ndjson.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));

    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toEqual({ name: 'obj1', value: 10 });
    expect(parsed[1]).toEqual({ name: 'obj2', value: 20 });
    expect(parsed[2]).toEqual({ name: 'obj3', value: 30 });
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

  it("prioritizes small models on 8GB RAM CPU (avoids 32B/70B)", () => {
    // Test that pickBestLocalOllamaModel correctly prioritizes smaller models on 8GB RAM CPU
    const models = [
      "llama3:70b",
      "qwen2.5-coder:32b",
      "qwen2.5-coder:14b",
      "qwen2.5-coder:7b",
      "qwen2.5-coder:3b",
      "deepseek-coder:6.7b",
      "phi3:3.8b",
    ];
    const hardware = { totalRamGb: 8, freeRamGb: 4, cpuCores: 4, gpu: false };
    
    const best = pickBestLocalOllamaModel(models, "developer", hardware);
    
    // Should NOT pick 70B or 32B models on 8GB RAM
    expect(best).not.toBe("llama3:70b");
    expect(best).not.toBe("qwen2.5-coder:32b");
    
    // Should pick a model <= 14B (preferably 7B or 3B for coder role)
    expect(["qwen2.5-coder:7b", "qwen2.5-coder:3b", "deepseek-coder:6.7b", "phi3:3.8b", "qwen2.5-coder:14b"]).toContain(best);
    
    // With GPU, larger models could be considered (but we test CPU here)
    const bestWithGpu = pickBestLocalOllamaModel(models, "developer", { ...hardware, gpu: true });
    // On GPU, it might pick larger models, but still should prefer coder models
    expect(bestWithGpu).toBeTruthy();
  });

  it("falls back to smallest available large model when only 32B/70B are available on 8GB CPU", () => {
    // Edge case: only large models available — should pick the smallest (32B) rather than returning null
    const onlyLargeModels = ["llama3:70b", "qwen2.5-coder:32b"];
    const hardware = { totalRamGb: 8, freeRamGb: 4, cpuCores: 4, gpu: false };
    
    const best = pickBestLocalOllamaModel(onlyLargeModels, "developer", hardware);
    
    // Should pick 32B as the lesser evil (smallest available)
    expect(best).toBe("qwen2.5-coder:32b");
    expect(best).not.toBe("llama3:70b");
  });

  it("parsuje wiele bloków tool_call z końcowymi przecinkami wewnątrz JSON", () => {
    const text = [
      "<tool_call>",
      '{"name":"read_file","arguments":{"path":"src/lib/forgeClient.ts",}}',
      "</tool_call>",
      "<tool_call>",
      '{"name":"run_tests","arguments":{"target":"tests/forgeParserEdgeCases.test.ts",}}',
      "</tool_call>",
    ].join("\n");

    const calls = extractInlineToolCallsFromText(text);

    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({ id: expect.any(String), name: 'read_file', arguments: { path: 'src/lib/forgeClient.ts' } });
    expect(calls[1]).toEqual({ id: expect.any(String), name: 'run_tests', arguments: { target: 'tests/forgeParserEdgeCases.test.ts' } });
  });

  it('obsługuje wiele bloków tool_call z końcowymi przecinkami i różnymi strukturami', () => {
    const text = `
      <tool_call>{"tool": "edit_file", "args": {"path": "src/lib/forgeClient.ts"},}</tool_call>
      <tool_call>{"tool_name": "write_file", "input": {"path": "src/lib/newFile.ts"},}</tool_call>
    `;
    const calls = extractInlineToolCallsFromText(text);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({ id: expect.any(String), name: 'edit_file', arguments: { path: 'src/lib/forgeClient.ts' } });
    expect(calls[1]).toEqual({ id: expect.any(String), name: 'write_file', arguments: { path: 'src/lib/newFile.ts' } });
  });
});
