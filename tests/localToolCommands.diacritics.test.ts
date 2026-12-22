import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — tolerancja STT (brak polskich znaków diakrytycznych)", () => {
  it("rozpoznaje komendę 'wlacz' jako preset standard", () => {
    const cmd = parseLocalToolCommand("wlacz");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect((cmd!.input as any).type).toBe("preset");
    expect((cmd!.input as any).preset).toBe("standard");
  });

  it("rozpoznaje komendę 'wylacz' jako preset standard", () => {
    const cmd = parseLocalToolCommand("wylacz");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect((cmd!.input as any).type).toBe("preset");
    expect((cmd!.input as any).preset).toBe("standard");
  });

  it("rozpoznaje komendę 'status' jako hardware_health", () => {
    const cmd = parseLocalToolCommand("status");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("hardware_health");
  });

  it("rozpoznaje komendę 'pokaz' jako otwarcie prawego panelu", () => {
    const cmd = parseLocalToolCommand("pokaz");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect((cmd!.input as any).type).toBe("right");
    expect((cmd!.input as any).open).toBe(true);
  });

  it("rozpoznaje warianty z końcówkami (np. 'wlacz system', 'status jarvisa')", () => {
    expect(parseLocalToolCommand("wlacz system")!.name).toBe("ui_command");
    expect(parseLocalToolCommand("wylacz jarvis")!.name).toBe("ui_command");
    expect(parseLocalToolCommand("status komputera")!.name).toBe("hardware_health");
    expect(parseLocalToolCommand("pokaz panel")!.name).toBe("ui_command");
  });
});