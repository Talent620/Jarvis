import { describe, expect, it } from "vitest";
import { resolveOllamaTimeoutMs } from "../forge/providers.mjs";

describe("Forge local Ollama timeout", () => {
  it("allows a CPU light host enough time for a local model response", () => {
    expect(resolveOllamaTimeoutMs({ cpuCores: 4, gpu: null })).toBe(600_000);
  });

  it("keeps explicit timeouts and the normal hardware default", () => {
    expect(resolveOllamaTimeoutMs({ cpuCores: 4, gpu: null }, 30_000)).toBe(30_000);
    expect(resolveOllamaTimeoutMs({ cpuCores: 8, gpu: null })).toBe(120_000);
  });
});
