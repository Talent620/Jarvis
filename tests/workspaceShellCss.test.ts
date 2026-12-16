import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

describe("JARVIS 7.0 — Workspace Shell CSS, Tokeny & Strażnicy (P1)", () => {
  it("1. src/styles/tokens.css definiuje pełne tokeny --oss-* i override body.theme-light", () => {
    const tokens = read("src/styles/tokens.css");
    expect(tokens).toContain("--oss-bg-0:");
    expect(tokens).toContain("--oss-accent: #2dd4bf;");
    expect(tokens).toContain("--oss-rail-w: 228px;");
    expect(tokens).toContain("--oss-statusbar-h: 26px;");
    expect(tokens).toContain("body.theme-light");
  });

  it("2. src/main.tsx importuje tokens.css przed index.css", () => {
    const mainSrc = read("src/main.tsx");
    const iTok = mainSrc.indexOf('./styles/tokens.css"');
    const iIdx = mainSrc.indexOf('./styles/index.css"');
    expect(iTok).toBeGreaterThan(-1);
    expect(iIdx).toBeGreaterThan(iTok);
  });

  it("3. index.css zawiera pełnoekranowe reguły body.ows-shell bez rozmycia blur, :has ani :where", () => {
    const css = read("src/styles/index.css");
    const marker = "Obsidian Sovereign Studio 2.0 — Global Workspace Shell";
    const start = css.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const section = css.slice(start).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(section).toContain('body.ows-shell .sheet:not(.live):not(.hud):not([data-dialog="true"])');
    expect(section).not.toMatch(/backdrop-filter\s*:\s*blur/i);
    expect(section).not.toMatch(/:has\(|:where\(/);
  });

  it("4. Modal.tsx i PermissionDialog.tsx obsługują atrybut data-dialog bez zmiany nazwy klasy .sheet", () => {
    const modalSrc = read("src/components/Modal.tsx");
    const permSrc = read("src/components/PermissionDialog.tsx");
    expect(modalSrc).toContain('variant?: "workspace" | "dialog"');
    expect(modalSrc).toContain("data-dialog={");
    expect(permSrc).toContain('className="sheet" data-dialog="true"');
  });

  it("5. nowe pliki Workspace są wolne od lookbehind, Unicode property escapes i .replaceAll()/.at()", () => {
    const files = [
      "src/lib/workspaceState.ts",
      "src/lib/workspaceNav.ts",
      "src/lib/capabilityGateway.ts",
      "src/components/workspace/ResizablePane.tsx",
      "src/components/workspace/WorkspaceLayout.tsx",
      "src/components/workspace/WorkspaceBreadcrumbs.tsx",
      "src/components/workspace/WorkspaceStatusBar.tsx",
    ];
    for (const f of files) {
      const s = read(f);
      expect(s, f).not.toMatch(/\(\?<[=!]/);
      expect(s, f).not.toMatch(/\\p\{/);
      expect(s, f).not.toMatch(/\.replaceAll\(/);
      expect(s, f).not.toMatch(/\.at\(/);
    }
  });
});
