import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(process.cwd());

describe("M9 — Testy charakteryzujące przed odchudzaniem gigantów (ADR-0024)", () => {
  it("src/App.tsx istnieje i zachowuje kluczowy eksport komponentu App", () => {
    const appPath = path.join(ROOT, "src", "App.tsx");
    const content = fs.readFileSync(appPath, "utf8");
    expect(content).toContain("export default function App");
    const lineCount = content.split("\n").length;
    expect(lineCount).toBeGreaterThan(100);
    // Próg bazowy ADR-0024: nie pozwalamy na niekontrolowany rozrost powyżej stanu bazowego + mały bufor
    expect(lineCount).toBeLessThanOrEqual(6100);
  });

  it("electron/main.cjs istnieje i zachowuje rejestrację kluczowych kanałów IPC", () => {
    const mainPath = path.join(ROOT, "electron", "main.cjs");
    const content = fs.readFileSync(mainPath, "utf8");
    expect(content).toContain("ipcMain.handle");
    const lineCount = content.split("\n").length;
    expect(lineCount).toBeGreaterThan(100);
    expect(lineCount).toBeLessThanOrEqual(4250);
  });

  it("plan wydzieleń ADR-0024 istnieje w project-memory/decisions", () => {
    const adrPath = path.join(ROOT, "project-memory", "decisions", "ADR-0024-giant-files-extraction-plan.md");
    expect(fs.existsSync(adrPath)).toBe(true);
    const adr = fs.readFileSync(adrPath, "utf8");
    expect(adr).toContain("src/App.tsx");
    expect(adr).toContain("electron/main.cjs");
  });
});
