import { describe, it, expect } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";

describe("parseLocalToolCommand — tolerancja STT i harmonia kontraktów z App.tsx", () => {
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

  it("rozpoznaje literówki STT i rozróżnia zwykłe otwarcie widoku od osobnego okna", () => {
    const inPlace = parseLocalToolCommand("otwóż zadania");
    expect(inPlace).not.toBeNull();
    expect(inPlace!.name).toBe("ui_command");
    expect(inPlace!.input.type).toBe("open_module_window");
    expect(inPlace!.input.moduleId).toBe("tasks");
    expect(inPlace!.input.separate).toBe(false);

    const separateWin = parseLocalToolCommand("otwórz zadania w osobnym oknie");
    expect(separateWin).not.toBeNull();
    expect(separateWin!.name).toBe("ui_command");
    expect(separateWin!.input.type).toBe("open_module_window");
    expect(separateWin!.input.moduleId).toBe("tasks");
    expect(separateWin!.input.separate).toBe(true);

    const mgr = parseLocalToolCommand("menedzer okien");
    expect(mgr).not.toBeNull();
    expect(mgr!.name).toBe("ui_command");
    expect(mgr!.input.type).toBe("window_manager");
  });

  it("mapuje komendy wyciszenia głosu na voice_stop zamiast klawisza multimedialnego OS", () => {
    for (const phrase of ["cicho", "przestań mówić", "nie mów", "Jarvis, zamilcz"]) {
      const cmd = parseLocalToolCommand(phrase);
      expect(cmd, phrase).not.toBeNull();
      expect(cmd!.name, phrase).toBe("ui_command");
      expect(cmd!.input.type, phrase).toBe("voice_stop");
    }
    const stopMedia = parseLocalToolCommand("zatrzymaj odtwarzanie");
    expect(stopMedia).toEqual({ name: "desktop_media", input: { action: "stop" } });
  });

  it("wyciszenie działa przed filtrami negacji i nie wywołuje sterowania multimedialnego", () => {
    const cmd = parseLocalToolCommand("nie mów");
    expect(cmd).not.toBeNull();
    expect(cmd!.name).toBe("ui_command");
    expect(cmd!.input.type).toBe("voice_stop");

    const stopCmd = parseLocalToolCommand("stop");
    expect(stopCmd).toBeNull();

    const mediaCmd = parseLocalToolCommand("zatrzymaj muzykę");
    expect(mediaCmd).toEqual({ name: "desktop_media", input: { action: "playpause" } });
  });

  it("ignoruje faktyczne zaprzeczenia akcji i polecenia anulowania", () => {
    expect(parseLocalToolCommand("nie otwieraj zadań")).toBeNull();
    expect(parseLocalToolCommand("nie uruchamiaj forge")).toBeNull();
    expect(parseLocalToolCommand("anuluj uruchamianie")).toBeNull();
  });

  it("poprawnie dopasowuje 'użycie ramu' po foldBasicPl (bez martwych ogonków)", () => {
    const cmd = parseLocalToolCommand("użycie ramu");
    expect(cmd).toEqual({ name: "hardware_health", input: {} });
  });
});
