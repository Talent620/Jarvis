import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — tolerancja STT (interpunkcja Whisper)", () => {
  it("usuwa nadmiarowe znaki interpunkcyjne z początku i końca pytania o godzinę", () => {
    const cmd = parseLocalToolCommand("  ...która godzina?!  ");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect(cmd!.input.type).toBe("time");
  });

  it("poprawnie parsuje pytanie o datę z wielokropkiem i przecinkiem", () => {
    const cmd = parseLocalToolCommand("  jaka dziś data... ");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect(cmd!.input.type).toBe("date");
  });

  it("zwraca null dla pustego lub samych znaków interpunkcyjnych", () => {
    expect(parseLocalToolCommand("   ")).toBeNull();
    expect(parseLocalToolCommand(".,!?;:")).toBeNull();
  });
});
