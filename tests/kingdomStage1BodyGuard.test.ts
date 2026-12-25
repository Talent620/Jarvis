import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { resolveVoiceMode } from "../src/lib/voice";
import { verifyDynamicScreensBoot } from "../src/lib/screenBootGuard";

const ROOT = path.resolve(process.cwd());

describe("ETAP 1 — Jedno ciało (Start bez wpadek, brak ReferenceError)", () => {
  it("src/App.tsx nie zawiera żadnego surowego lazy(() => import(...)) — wszystkie ekrany używają lazyWithRetry", () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8");
    const rawMatches = src.match(/\blazy\s*\(\s*\(\s*\)\s*=>\s*import\(/g) || [];
    expect(rawMatches.length).toBe(0);
    expect(src).toContain('lazyWithRetry(() => import("./components/Settings"))');
  });

  it("resolveVoiceMode jest jawnie eksportowane z src/lib/voice.ts (brak błędu ReferenceError)", () => {
    expect(typeof resolveVoiceMode).toBe("function");
  });

  it("verifyDynamicScreensBoot wykrywa uszkodzony ekran SettingsPanel i uruchamia rollback albo pojedyncze odświeżenie", async () => {
    const okRes = await verifyDynamicScreensBoot({
      SettingsPanel: async () => ({ default: () => null }),
      ForgeWorkspace: async () => ({ default: () => null }),
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.recoveryAction).toBe("none");

    let rolledBack = false;
    const rbRes = await verifyDynamicScreensBoot(
      { SettingsPanel: async () => { throw new Error("Failed to fetch dynamically imported module"); } },
      { requestRollbackStaging: async () => { rolledBack = true; return true; } },
    );
    expect(rbRes.ok).toBe(false);
    expect(rbRes.failedScreens).toEqual(["SettingsPanel"]);
    expect(rbRes.recoveryAction).toBe("rollback_staging");
    expect(rolledBack).toBe(true);

    let reloads = 0;
    const r1 = await verifyDynamicScreensBoot(
      { SettingsPanel: async () => { throw new Error("chunk err"); } },
      { triggerReload: () => { reloads += 1; } },
    );
    expect(r1.recoveryAction).toBe("single_reload");
    expect(reloads).toBe(1);

    const r2 = await verifyDynamicScreensBoot(
      { SettingsPanel: async () => { throw new Error("chunk err"); } },
      { triggerReload: () => { reloads += 1; } },
    );
    expect(r2.recoveryAction).toBe("manual_rebuild");
    expect(reloads).toBe(1);
  });

  it("wszystkie skrypty electron/*.cjs i forge/*.mjs przechodzą node --check bez błędów składni", () => {
    for (const dir of ["electron", "forge"]) {
      const fullDir = path.join(ROOT, dir);
      const files = fs.readdirSync(fullDir).filter((f) => f.endsWith(".cjs") || f.endsWith(".mjs"));
      for (const f of files) {
        execFileSync(process.execPath, ["--check", path.join(fullDir, f)], { stdio: "pipe" });
      }
    }
    expect(true).toBe(true);
  });
});
