import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

describe("Obsidian Sovereign Luxury 4.0 — Full Studio Suite & Zero-Blur UI guards", () => {
  it("sovereignLuxuryWow.css jest ładowany na końcu kaskady CSS w src/main.tsx", () => {
    const main = read("src/main.tsx");
    const adaptIdx = main.indexOf('./styles/adaptiveCommandCenter.css');
    const luxIdx = main.indexOf('./styles/sovereignLuxuryWow.css');
    expect(adaptIdx).toBeGreaterThan(-1);
    expect(luxIdx).toBeGreaterThan(adaptIdx);
    expect(existsSync(resolve(ROOT, "src/styles/sovereignLuxuryWow.css"))).toBe(true);
  });

  it("ZERO aktywnych backdrop-filter: blur w całym src/styles/ oraz brak :has( / :where( / in oklab w sovereignLuxuryWow.css", () => {
    const styleDir = resolve(ROOT, "src/styles");
    const cssFiles = readdirSync(styleDir).filter((f) => f.endsWith(".css"));
    const blurOffenders: string[] = [];
    for (const f of cssFiles) {
      const stripped = readFileSync(resolve(styleDir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      if (/(?:-webkit-)?backdrop-filter\s*:\s*blur/i.test(stripped)) {
        blurOffenders.push(f);
      }
    }
    expect(blurOffenders).toEqual([]);

    const luxCss = read("src/styles/sovereignLuxuryWow.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(luxCss).not.toMatch(/:has\(|:where\(/);
    expect(luxCss).not.toMatch(/\bin\s+oklab\b|\bin\s+oklch\b/i);
  });

  it(".clip-widget oraz .omni-hud są przeniesione do górnej strefy (bez kolizji z Composerem)", () => {
    const luxCss = read("src/styles/sovereignLuxuryWow.css");

    const clipStart = luxCss.indexOf(".clip-widget");
    expect(clipStart).toBeGreaterThan(-1);
    const clipBlock = luxCss.slice(clipStart, luxCss.indexOf("}", clipStart));
    expect(clipBlock).toMatch(/bottom\s*:\s*auto/);
    expect(clipBlock).toMatch(/top\s*:/);

    const omniStart = luxCss.indexOf(".omni-hud");
    expect(omniStart).toBeGreaterThan(-1);
    const omniBlock = luxCss.slice(omniStart, luxCss.indexOf("}", omniStart));
    expect(omniBlock).toMatch(/bottom\s*:\s*auto/);
    expect(omniBlock).toMatch(/top\s*:/);
  });

  it("nowy branding JARVIS 7.0, mikro-nagłówek .sn-msg-head, przełącznik klimatu oraz ekrany Studio v4 są wpięte", () => {
    const rail = read("src/components/CommandRail.tsx");
    expect(rail).toContain("JARVIS 7.0");
    expect(rail).toContain("SOVEREIGN AI OS");

    const conv = read("src/components/Conversation.tsx");
    expect(conv).toContain("sn-msg-head");
    expect(conv).toContain("Sovereign Core");
    expect(conv).toContain("sn-voice-pill");
    expect(conv).toContain("slw-hero-stage");
    expect(conv).toContain("slw-hero-now");

    const composer = read("src/components/Composer.tsx");
    expect(composer).toContain("composer-tools-luxury");
    expect(composer).toContain("conv-mode-seg-luxury");
    expect(composer).toContain("composer-kbd-hint");

    const dock = read("src/components/LiveDock.tsx");
    expect(dock).toContain("jld-luxury-card");
    expect(dock).toContain("CINEMA-DUPLEX");
    expect(dock).toContain("jld-epistemic-pill");

    const liveOverlay = read("src/components/LiveOverlay.tsx");
    expect(liveOverlay).toContain("slw-live-duplex-hud");
    expect(liveOverlay).toContain("Dokończ myśl");

    const settings = read("src/components/Settings.tsx");
    expect(settings).toContain('role="tablist"');
    expect(settings).toContain("aria-selected={tab === t.id}");
    expect(settings).toContain("slw-settings-meta-pills");

    const more = read("src/components/More.tsx");
    expect(more).toContain("slw-more-panel");
    expect(more).toContain("slw-more-recommend");
    expect(more).toContain('role="tablist"');
    expect(more).toContain("aria-selected");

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
      "src/components/LiveOverlay.tsx",
      "src/components/Settings.tsx",
      "src/components/More.tsx",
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
