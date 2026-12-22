import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  analyzeModulePurposeAndFit,
  findDuplicateRegexAlternations,
  scanLateralSystemObservations,
  validateArchitecturalHarmony,
} from "../forge/architecture-harmony.mjs";
import {
  buildMonthLongPromptCatalog,
  createNonstopAutonomousQueue,
} from "../forge/nonstop-autonomous-queue.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function makeTempRepo(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-harmony-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@jarvis.local"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "JARVIS Harmony Test"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
  return dir;
}

describe("Forge 14.0 — Silnik Harmonii Architektonicznej i Anty-Slopu", () => {
  it("rozpoznaje celowość localToolCommands.ts, powiązania z App.tsx oraz generuje kartę harmonii", () => {
    const out = analyzeModulePurposeAndFit({
      repoRoot: REPO_ROOT,
      targetFiles: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
      title: "Parzystość komend głosowych",
      goal: "Zweryfikuj kontrakty ui_command",
    });
    expect(out.harmonyRationale.subsystemPl).toContain("Komend Głosowych");
    expect(out.harmonyRationale.callers.some((c) => c.includes("App.tsx"))).toBe(true);
    expect(out.harmonyRationale.exportedSymbols).toContain("parseLocalToolCommand");
    expect(out.harmonyBriefPrompt).toContain("PO CO");
    expect(out.harmonyBriefPrompt).toContain("Z CZYM SIĘ ŁĄCZY");
    expect(out.harmonyBriefPrompt).toContain("foldBasicPl");
  });

  it("wykrywa zduplikowane alternacje regex (np. menedzer okien ×9)", () => {
    const badLine = "if (/^(?:menedzer\\s+okien|menedżer\\s+okien|menedzer\\s+okien|ustawienia|ustawienia)$/.test(f)) return null;";
    const dups = findDuplicateRegexAlternations(badLine);
    expect(dups).toContain("menedzer\\s+okien");
    expect(dups).toContain("ustawienia");
    expect(findDuplicateRegexAlternations("if (/^(?:a|b|c)$/.test(f)) return null;")).toEqual([]);
  });

  it("blokuje osierocone pliki, usunięte eksporty, martwe ogonki na f oraz niepodpięte ui_command.type", () => {
    const repo = makeTempRepo({
      "src/lib/localToolCommands.ts": [
        "export function parseLocalToolCommand(text: string) {",
        "  const f = text.toLowerCase();",
        "  if (/^(?:czas)$/.test(f)) return { name: \"ui_command\", input: { type: \"time\" } };",
        "  return null;",
        "}",
        "export function helperKeep() { return 1; }",
      ].join("\n"),
      "src/App.tsx": "if (uiAct.type === \"time\") { console.log(1); }\n",
      "tests/localToolCommands.punctuation.test.ts": "import { it, expect } from 'vitest'; it('ok', () => expect(1).toBe(1));\n",
    });

    try {
      const task = {
        targetFiles: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
        verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
      };

      // 1) Osierocony plik
      const orphanRes = validateArchitecturalHarmony({
        repoRoot: repo,
        worktreePath: repo,
        changedFiles: [{ path: "tests/localToolCommands.stt_typos.test.ts", action: "created" }],
        task,
      });
      expect(orphanRes.ok).toBe(false);
      expect(orphanRes.violations[0].rule).toBe("no_orphan_files");

      // 2) Utwórz kopię roboczą (worktree symulowane w osobnym katalogu) z naruszeniami
      const wt = makeTempRepo({
        "src/lib/localToolCommands.ts": [
          "export function parseLocalToolCommand(text: string) {",
          "  const f = text.toLowerCase();",
          "  if (/^(?:menedżer|czas)$/.test(f)) return { name: \"ui_command\", input: { type: \"ghost_cmd\" } };",
          "  return null;",
          "}",
        ].join("\n"),
        "src/App.tsx": "if (uiAct.type === \"time\") { console.log(1); }\n",
      });
      try {
        // Commit w wt ma już nowy stan — przetestujmy detekcję przez modyfikację pliku (niecommitowaną)
        fs.writeFileSync(
          path.join(wt, "src/lib/localToolCommands.ts"),
          [
            "export function parseLocalToolCommand(text: string) {",
            "  const f = text.toLowerCase();",
            "  if (/^(?:czas|czas)$/.test(f)) return { name: \"ui_command\", input: { type: \"ghost_cmd\" } };",
            "  if (/^(?:użycie ramu)$/.test(f)) return { name: \"hardware_health\", input: {} };",
            "  return null;",
            "}",
          ].join("\n"),
          "utf8",
        );
        const res = validateArchitecturalHarmony({
          repoRoot: repo,
          worktreePath: wt,
          changedFiles: [{ path: "src/lib/localToolCommands.ts", action: "modified" }],
          task,
        });
        expect(res.ok).toBe(false);
        const rules = res.violations.map((v) => v.rule);
        expect(rules).toContain("preserve_exports");
        expect(rules).toContain("no_regex_slop");
        expect(rules).toContain("ui_command_wired");

        fs.writeFileSync(
          path.join(wt, "src/lib/localToolCommands.ts"),
          [
            "export function parseLocalToolCommand(text: string) {",
            "  const f = text.toLowerCase();",
            "  if (/^(?:użycie ramu)$/.test(f)) return { name: \"hardware_health\", input: {} };",
            "  return null;",
            "}",
            "export function helperKeep() { return 1; }",
          ].join("\n"),
          "utf8",
        );
        const diacRes = validateArchitecturalHarmony({
          repoRoot: repo,
          worktreePath: wt,
          changedFiles: [{ path: "src/lib/localToolCommands.ts", action: "modified" }],
          task,
        });
        expect(diacRes.ok).toBe(false);
        expect(diacRes.violations.map((v) => v.rule)).toContain("no_folded_diacritics");
      } finally {
        fs.rmSync(wt, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("potwierdza 100% parzystość ui_command i brak duplikatów regex w rzeczywistym repozytorium JARVIS", () => {
    const obs = scanLateralSystemObservations(REPO_ROOT);
    expect(obs.findings.filter((f) => /Rozjazd|powieloną|martwe polskie/.test(f))).toEqual([]);
  });

  it("układa katalog 260 zadań w przeplocie Round-Robin między 13 kategoriami", () => {
    const catalog = buildMonthLongPromptCatalog(1);
    expect(catalog.length).toBe(260);
    const first13Categories = new Set(catalog.slice(0, 13).map((t) => t.category));
    expect(first13Categories.size).toBe(13);
    expect(first13Categories.has("system_harmony_bridges")).toBe(true);

    const repo = makeTempRepo({ "README.md": "# test\n" });
    try {
      const q = createNonstopAutonomousQueue({ repoRoot: repo, autoStartScheduler: false });
      const st = q.getStatus();
      expect(st.counts?.total).toBe(260);
      expect(st.liveJarvisSync).toBeTruthy();
      q.shutdown();
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
