import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { toolDefs } from "../src/lib/tools";
import { riskOf } from "../src/lib/permissions";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS, selectLiveVoiceTools } from "../src/lib/liveVoice";

const ROOT = resolve(__dirname, "..");

function readSrc(rel: string): string {
  return readFileSync(resolve(ROOT, rel), "utf-8");
}

describe("JARVIS 7.0 — Kompletność narzędzi, routingu UI i strażników architektury", () => {
  it("1. narzędzia task_status, task_control i security_status są zarejestrowane w toolDefs z poprawnymi uprawnieniami", () => {
    const names = new Set(toolDefs.map((t) => t.name));
    expect(names.has("task_status")).toBe(true);
    expect(names.has("task_control")).toBe(true);
    expect(names.has("security_status")).toBe(true);

    expect(riskOf("task_status")).toBe("read");
    expect(riskOf("task_control")).toBe("write");
    expect(riskOf("security_status")).toBe("read");
  });

  it("2. toolSelector kieruje nowe narzędzia w intencjach productivity / system / device", () => {
    const selectorSrc = readSrc("src/lib/toolSelector.ts");
    expect(selectorSrc).toContain('"task_status"');
    expect(selectorSrc).toContain('"task_control"');
    expect(selectorSrc).toContain('"security_status"');
  });

  it("3. nowe narzędzia są w LIVE_VOICE_DESKTOP_TOOLS, a limit LIVE_VOICE_CORE_TOOLS (<= 62) jest zachowany", () => {
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("task_status")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("task_control")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("security_status")).toBe(true);

    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
    const mobileTools = selectLiveVoiceTools(toolDefs, riskOf, {
      allowOutbound: true,
      desktop: false,
    });
    expect(mobileTools.length).toBeLessThanOrEqual(62);
  });

  it("4. App.tsx używa wspólnego openLive, Ctrl+Shift+L, useConversationSessionState i montuje LiveDock", () => {
    const appSrc = readSrc("src/App.tsx");
    const matches = appSrc.match(/setShowLive\(true\)/g) || [];
    // Jedno jedyne wywołanie setShowLive(true) może występować wyłącznie wewnątrz openLive()
    expect(matches.length).toBe(1);
    expect(appSrc).toContain("useConversationSessionState");
    expect(appSrc).toContain("Ctrl+Shift+L");
    expect(appSrc).toContain("<LiveDock />");
    expect(appSrc).toContain("handleAutonomousTaskCommand");
    expect(appSrc).toContain("startAutonomousTask");
  });

  it("5. LiveDock i AutonomousTasksSection nie używają klasy .sheet (ochrona modalMigrationGuard) ani lookbehind", () => {
    const dockSrc = readSrc("src/components/LiveDock.tsx");
    const tasksSrc = readSrc("src/components/AutonomousTasksSection.tsx");

    expect(dockSrc).not.toMatch(/className=["`][^"`]*\bsheet\b/);
    expect(tasksSrc).not.toMatch(/className=["`][^"`]*\bsheet\b/);
    expect(dockSrc).not.toMatch(/\(\?<[=!]/);
    expect(tasksSrc).not.toMatch(/\(\?<[=!]/);
  });
});
