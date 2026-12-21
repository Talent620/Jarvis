import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

describe("Obsidian Sovereign Luxury 3.5 — Premium WOW UI guards", () => {
  it("sovereignLuxuryWow.css jest ładowany na końcu kaskady CSS w src/main.tsx", () => {
    const main = read("src/main.tsx");
    const adaptIdx = main.indexOf('./styles/adaptiveCommandCenter.css');
    const luxIdx = main.indexOf('./styles/sovereignLuxuryWow.css');
    expect(adaptIdx).toBeGreaterThan(-1);
    expect(luxIdx).toBeGreaterThan(adaptIdx);
    expect(existsSync(resolve(ROOT, "src/styles/sovereignLuxuryWow.css"))).toBe(true);
  });

  it("brak backdrop-filter, :has( i :where( w nowym arkuszu CSS oraz usunięty blur z .brain-popover", () => {
    const luxCss = read("src/styles/sovereignLuxuryWow.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(luxCss).not.toMatch(/backdrop-filter/i);
    expect(luxCss).not.toMatch(/:has\(|:where\(/);

    const indexCss = read("src/styles/index.css");
    const brainStart = indexCss.indexOf(".brain-popover {");
    expect(brainStart).toBeGreaterThan(-1);
    const brainBlock = indexCss.slice(brainStart, indexCss.indexOf("}", brainStart));
    expect(brainBlock).not.toMatch(/backdrop-filter/i);
  });

  it(".clip-widget jest przeniesiony z dołu na górę (bez kolizji z Composerem)", () => {
    const luxCss = read("src/styles/sovereignLuxuryWow.css");
    const clipStart = luxCss.indexOf(".clip-widget");
    expect(clipStart).toBeGreaterThan(-1);
    const clipBlock = luxCss.slice(clipStart, luxCss.indexOf("}", clipStart));
    expect(clipBlock).toMatch(/bottom\s*:\s*auto/);
    expect(clipBlock).toMatch(/top\s*:/);
  });

  it("nowy branding JARVIS 7.0, mikro-nagłówek .sn-msg-head oraz przełącznik klimatu są wpięte", () => {
    const rail = read("src/components/CommandRail.tsx");
    expect(rail).toContain("JARVIS 7.0");
    expect(rail).toContain("SOVEREIGN AI OS");

    const conv = read("src/components/Conversation.tsx");
    expect(conv).toContain("sn-msg-head");
    expect(conv).toContain("Sovereign Core");
    expect(conv).toContain("sn-voice-pill");

    const composer = read("src/components/Composer.tsx");
    expect(composer).toContain("composer-tools-luxury");
    expect(composer).toContain("conv-mode-seg-luxury");
    expect(composer).toContain("composer-kbd-hint");

    const dock = read("src/components/LiveDock.tsx");
    expect(dock).toContain("jld-luxury-card");
    expect(dock).toContain("CINEMA-DUPLEX");
    expect(dock).toContain("jld-epistemic-pill");

    const app = read("src/App.tsx");
    expect(app).toContain('data-testid="strip-theme-cycle-btn"');
    expect(app).toContain("messages.length === 0");
  });

  it("zmodyfikowane pliki TS/TSX spełniają kontrakt ES2019 (brak lookbehind, \\p{, .replaceAll, .at)", () => {
    const files = [
      "src/components/CommandRail.tsx",
      "src/components/Conversation.tsx",
      "src/components/Composer.tsx",
      "src/components/LiveDock.tsx",
      "src/main.tsx",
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
