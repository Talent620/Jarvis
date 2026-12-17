// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { formatLiveDirectorSummaryMarkdown, runLiveDirectorShow } from "../src/lib/liveDirectorEngine";

describe("JARVIS WOW Edition — podstawowe komendy 0 ms i Live Director", () => {
  it("rozpoznaje wszystkie podstawowe komendy systemowe, plików, obliczeń i WWW", () => {
    expect(parseLocalToolCommand("sprawdź komputer")).toEqual({ name: "hardware_health", input: {} });
    expect(parseLocalToolCommand("Jarvis parametry komputera")).toEqual({ name: "hardware_health", input: {} });
    expect(parseLocalToolCommand("ile mam wolnego ramu?")).toEqual({ name: "hardware_health", input: {} });

    expect(parseLocalToolCommand("jakie mam otwarte okna?")).toEqual({ name: "desktop_windows_list", input: {} });
    expect(parseLocalToolCommand("pokaż otwarte okna")).toEqual({ name: "desktop_windows_list", input: {} });

    expect(parseLocalToolCommand("głośniej")).toEqual({ name: "desktop_volume", input: { action: "up", percent: 10 } });
    expect(parseLocalToolCommand("ciszej")).toEqual({ name: "desktop_volume", input: { action: "down", percent: 10 } });
    expect(parseLocalToolCommand("wycisz")).toEqual({ name: "desktop_volume", input: { action: "mute" } });
    expect(parseLocalToolCommand("odcisz")).toEqual({ name: "desktop_volume", input: { action: "unmute" } });
    expect(parseLocalToolCommand("ustaw głośność na 45%")).toEqual({
      name: "desktop_volume",
      input: { action: "set", percent: 45 },
    });

    expect(parseLocalToolCommand("pauza muzyki")).toEqual({ name: "desktop_media", input: { action: "playpause" } });
    expect(parseLocalToolCommand("następny utwór")).toEqual({ name: "desktop_media", input: { action: "next" } });
    expect(parseLocalToolCommand("poprzedni utwór")).toEqual({ name: "desktop_media", input: { action: "prev" } });

    expect(parseLocalToolCommand("policz 125 * 48")).toEqual({ name: "calculate", input: { expression: "125 * 48" } });
    expect(parseLocalToolCommand("Jarvis oblicz (20 + 4) / 3")).toEqual({
      name: "calculate",
      input: { expression: "(20 + 4) / 3" },
    });

    expect(parseLocalToolCommand("pokaż pliki na pulpicie")).toEqual({
      name: "desktop_files_list",
      input: { path: "pulpit" },
    });
    expect(parseLocalToolCommand("pokaż pobrane pliki")).toEqual({
      name: "desktop_files_list",
      input: { path: "pobrane" },
    });
    expect(parseLocalToolCommand("znajdź plik raport.pdf")).toEqual({
      name: "desktop_files_search",
      input: { query: "raport.pdf", path: "~" },
    });

    expect(parseLocalToolCommand("wyszukaj w google sterownik PWM 12V")).toEqual({
      name: "open_url",
      input: { url: "https://www.google.com/search?q=sterownik%20PWM%2012V" },
    });
    expect(parseLocalToolCommand("otwórz youtube")).toEqual({
      name: "open_url",
      input: { url: "https://www.youtube.com" },
    });
    expect(parseLocalToolCommand("otwórz https://example.com")).toEqual({
      name: "open_url",
      input: { url: "https://example.com" },
    });

    expect(parseLocalToolCommand("uruchom kalkulator")).toEqual({
      name: "desktop_launch_app",
      input: { app: "kalkulator" },
    });
    expect(parseLocalToolCommand("odpal firefox")).toEqual({
      name: "desktop_launch_app",
      input: { app: "firefox" },
    });
  });

  it("rozpoznaje komendy UI Adaptive Command Center, czas/datę offline oraz pokaz WOW", () => {
    expect(parseLocalToolCommand("tryb focus")).toEqual({
      name: "ui_command",
      input: { type: "preset", preset: "focus" },
    });
    expect(parseLocalToolCommand("tryb operatora")).toEqual({
      name: "ui_command",
      input: { type: "preset", preset: "operator" },
    });
    expect(parseLocalToolCommand("układ research")).toEqual({
      name: "ui_command",
      input: { type: "preset", preset: "research" },
    });

    expect(parseLocalToolCommand("otwórz split-view")).toEqual({
      name: "ui_command",
      input: { type: "split", open: true },
    });
    expect(parseLocalToolCommand("zamknij split view")).toEqual({
      name: "ui_command",
      input: { type: "split", open: false },
    });
    expect(parseLocalToolCommand("pokaż prawy panel")).toEqual({
      name: "ui_command",
      input: { type: "right", open: true },
    });
    expect(parseLocalToolCommand("ukryj dolny panel")).toEqual({
      name: "ui_command",
      input: { type: "bottom", open: false },
    });

    expect(parseLocalToolCommand("która godzina?")).toEqual({ name: "ui_command", input: { type: "time" } });
    expect(parseLocalToolCommand("jaka dziś data?")).toEqual({ name: "ui_command", input: { type: "date" } });

    expect(parseLocalToolCommand("pokaz dla gościa")).toEqual({
      name: "ui_command",
      input: { type: "wow_showcase", autoStart: true },
    });
    expect(parseLocalToolCommand("zrób show")).toEqual({
      name: "ui_command",
      input: { type: "wow_showcase", autoStart: true },
    });
    expect(parseLocalToolCommand("tryb wow")).toEqual({
      name: "ui_command",
      input: { type: "wow_showcase", autoStart: true },
    });
    expect(parseLocalToolCommand("przedstaw się koledze")).toEqual({
      name: "ui_command",
      input: { type: "wow_showcase", autoStart: true },
    });
  });

  it("nie zwraca fałszywych trafień dla zwykłych zdań i pytań ogólnych", () => {
    expect(parseLocalToolCommand("co dziś robimy?")).toBeNull();
    expect(parseLocalToolCommand("uruchom to")).toBeNull();
    expect(parseLocalToolCommand("jak działa tranzystor MOSFET?")).toBeNull();
  });

  it("wykonuje 5-aktowy pokaz runLiveDirectorShow, generuje QR, .STL, zagadkę i podsumowanie Markdown", async () => {
    const spokenLines: string[] = [];
    const progressSnapshots: number[] = [];

    const report = await runLiveDirectorShow({
      guestName: "Tomek",
      skillIdea: "Kalkulator mocy grzałki 12V",
      challengePrompt: "Sterownik wentylatora 12V 8A",
      pcbWidthMm: 64,
      pcbDepthMm: 44,
      onActUpdate: (acts) => progressSnapshots.push(acts.length),
      onSpeak: (line) => spokenLines.push(line),
    });

    expect(report.aborted).toBe(false);
    expect(report.guestName).toBe("Tomek");
    expect(report.acts).toHaveLength(5);
    expect(progressSnapshots.length).toBeGreaterThanOrEqual(5);
    expect(spokenLines.length).toBe(5);

    expect(report.qrDataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(report.realityReport).toBeTruthy();
    expect(report.realityReport?.stlText).toContain("solid");
    expect(report.realityReport?.stlText).toContain("endsolid");
    expect(report.addedSkillName).toContain("Kalkulator mocy grzałki 12V");
    expect(report.riddle.question.length).toBeGreaterThan(5);
    expect(report.curiosity.title.length).toBeGreaterThan(3);

    const md = formatLiveDirectorSummaryMarkdown(report);
    expect(md).toContain("JARVIS Live Director — Pokaz Możliwości (Tomek)");
    expect(md).toContain("UKOŃCZONY");
    expect(md).toContain(report.addedSkillName);
    expect(md).toContain(report.qrUrl);
  });

  it("obsługuje bezpieczne przerwanie pokazu przez AbortController", async () => {
    const ctrl = new AbortController();
    ctrl.abort();

    const report = await runLiveDirectorShow({
      guestName: "Marek",
      signal: ctrl.signal,
    });

    expect(report.aborted).toBe(true);
    expect(report.acts).toHaveLength(5);
    expect(report.acts.every((a) => a.status === "skipped")).toBe(true);
  });

  it("zachowuje zgodność z ES2019 w plikach WOW Edition", () => {
    const repoRoot = path.resolve(__dirname, "..");
    const files = [
      "src/lib/localToolCommands.ts",
      "src/lib/liveDirectorEngine.ts",
      "src/components/ShowcaseWorkspace.tsx",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(repoRoot, rel), "utf8");
      expect(src).not.toContain(".replaceAll(");
      expect(src).not.toContain(".at(");
      expect(src).not.toMatch(/\(\?<[=!]/);
    }
  });
});
