import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — autonomiczna kolejka 24/7 (nonstop_queue)", () => {
  it("rozpoznaje włączanie kolejki 24/7 z różnymi wariantami", () => {
    const cmd1 = parseLocalToolCommand("włącz kolejkę 24/7");
    expect(cmd1).not.toBeNull();
    expect(cmd1!.name).toBe("ui_command");
    expect(cmd1!.input.type).toBe("nonstop_queue");
    expect(cmd1!.input.action).toBe("enable");

    const cmd2 = parseLocalToolCommand("uruchom kolejkę darmowych zadań");
    expect(cmd2).not.toBeNull();
    expect(cmd2!.input.action).toBe("enable");

    const cmd3 = parseLocalToolCommand("wznów autonomiczną kolejkę ulepszania");
    expect(cmd3).not.toBeNull();
    expect(cmd3!.input.action).toBe("enable");
  });

  it("rozpoznaje wyłączanie kolejki 24/7 z różnymi wariantami", () => {
    const cmd1 = parseLocalToolCommand("wyłącz kolejkę 24/7");
    expect(cmd1).not.toBeNull();
    expect(cmd1!.name).toBe("ui_command");
    expect(cmd1!.input.type).toBe("nonstop_queue");
    expect(cmd1!.input.action).toBe("disable");

    const cmd2 = parseLocalToolCommand("zatrzymaj kolejkę darmowych zadań");
    expect(cmd2).not.toBeNull();
    expect(cmd2!.input.action).toBe("disable");

    const cmd3 = parseLocalToolCommand("pauzuj autonomiczną kolejkę ulepszania");
    expect(cmd3).not.toBeNull();
    expect(cmd3!.input.action).toBe("disable");
  });

  it("rozpoznaje status kolejki 24/7 z różnymi wariantami", () => {
    const cmd1 = parseLocalToolCommand("status kolejki 24/7");
    expect(cmd1).not.toBeNull();
    expect(cmd1!.name).toBe("ui_command");
    expect(cmd1!.input.type).toBe("nonstop_queue");
    expect(cmd1!.input.action).toBe("status");

    const cmd2 = parseLocalToolCommand("co robi kolejka 24/7");
    expect(cmd2).not.toBeNull();
    expect(cmd2!.input.action).toBe("status");
  });

  it("[Nadzorca] Trzy zadania READY_TO_APPLY blokujące się na localToolCommands.ts", () => {
    // Test regresyjny weryfikujący, że kolejka 24/7 nie jest blokowana przez
    // niezatwierdzone zmiany w localToolCommands.ts (3 zadania READY_TO_APPLY).
    // Sprawdzamy, że komendy kolejki nadal są poprawnie rozpoznawane.
    const enableCmd = parseLocalToolCommand("włącz kolejkę 24/7");
    expect(enableCmd).not.toBeNull();
    expect(enableCmd!.name).toBe("ui_command");
    expect(enableCmd!.input.type).toBe("nonstop_queue");
    expect(enableCmd!.input.action).toBe("enable");

    const disableCmd = parseLocalToolCommand("wyłącz kolejkę 24/7");
    expect(disableCmd).not.toBeNull();
    expect(disableCmd!.name).toBe("ui_command");
    expect(disableCmd!.input.type).toBe("nonstop_queue");
    expect(disableCmd!.input.action).toBe("disable");

    const statusCmd = parseLocalToolCommand("status kolejki 24/7");
    expect(statusCmd).not.toBeNull();
    expect(statusCmd!.name).toBe("ui_command");
    expect(statusCmd!.input.type).toBe("nonstop_queue");
    expect(statusCmd!.input.action).toBe("status");
  });
});