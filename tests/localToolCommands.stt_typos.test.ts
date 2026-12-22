import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — tolerancja literówek STT przy otwieraniu modułów", () => {
  it("rozpoznaje polecenie otwarcia modułu zadań mimo literówki 'otworz'", () => {
    const cmd = parseLocalToolCommand("otworz zadania");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect(cmd!.input.type).toBe("open_module_window");
    expect(cmd!.input.moduleId).toBe("zadania");
  });

  it("rozpoznaje polecenie otwarcia menedżera okien mimo literówki 'menedzer'", () => {
    const cmd = parseLocalToolCommand("menedzer okien");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect(cmd!.input.type).toBe("window_manager");
  });
});