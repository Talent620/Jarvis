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
