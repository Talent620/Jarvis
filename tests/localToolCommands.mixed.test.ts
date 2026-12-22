import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — mieszane liczby i słowa (STT)", () => {
  it("parsuje mieszane liczby i słowa w pytaniu o godzinę (np. 'godzina 15', 'godzina pierwsza')", () => {
    const cmd1 = parseLocalToolCommand("godzina 15");
    expect(cmd1).not.toBeNull();
    expect(cmd1!.name).toBe("ui_command");
    expect(cmd1!.input.type).toBe("time");

    const cmd2 = parseLocalToolCommand("podaj godzine pierwsza");
    expect(cmd2).not.toBeNull();
    expect(cmd2!.name).toBe("ui_command");
    expect(cmd2!.input.type).toBe("time");
  });

  it("parsuje mieszane liczby i słowa w pytaniu o datę (np. 'data 12', 'jaka data dzis jest pierwszy')", () => {
    const cmd1 = parseLocalToolCommand("data 12");
    expect(cmd1).not.toBeNull();
    expect(cmd1!.name).toBe("ui_command");
    expect(cmd1!.input.type).toBe("date");

    const cmd2 = parseLocalToolCommand("jaka data dzis jest pierwszy");
    expect(cmd2).not.toBeNull();
    expect(cmd2!.name).toBe("ui_command");
    expect(cmd2!.input.type).toBe("date");
  });
});