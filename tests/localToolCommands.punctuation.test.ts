import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — tolerancja STT (interpunkcja Whisper)", () => {
  it("usuwa nadmiarowe znaki interpunkcyjne z początku i końca", () => {
    const cmd = parseLocalToolCommand("  ...Jarvis, dodaj zadanie: Kupić mleko.  ");
    expect(cmd).not.toBeNull();
    expect(cmd!.kind).toBe("todo.add");
    expect(cmd!.title).toBe("Kupić mleko");
  });

  it("poprawnie parsuje komendę z przecinkiem i kropką na końcu", () => {
    const cmd = parseLocalToolCommand("Jarvis, otwórz stronę example.com.");
    expect(cmd).not.toBeNull();
    expect(cmd!.kind).toBe("browser.open");
    expect(cmd!.url).toBe("https://example.com");
  });

  it("zwraca null dla pustego lub samych znaków interpunkcyjnych", () => {
    expect(parseLocalToolCommand("   ")).toBeNull();
    expect(parseLocalToolCommand(".,!?;:")).toBeNull();
  });
});