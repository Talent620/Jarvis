/**
 * JARVIS 7.0 — Gemini Live First + Mistrzowska Rozmowa + Radar PC + Kursor/Ghost AR/Karty.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "../src/lib/store";
import { ensureOwnerDefaultAutonomy, riskOf } from "../src/lib/permissions";
import {
  LIVE_VOICE_DESKTOP_TOOLS,
  pickLiveEngine,
} from "../src/lib/liveVoice";
import {
  autoCaptureLiveMemoryFact,
  buildLiveConversationPrompt,
} from "../src/lib/liveConversationIntelligence";
import { parseOmniVoiceCommand } from "../src/lib/omniReflex";

const require = createRequire(import.meta.url);
const radarMod = require("../electron/pc-knowledge-radar.cjs") as {
  createPcKnowledgeRadar: (opts: {
    homeDir: string;
    userDataDir: string;
    appDirs: string[];
    binDirs: string[];
    dpkgLogPath?: string;
    onNewApps?: (apps: Array<{ name: string }>) => void;
  }) => {
    scan: (opts?: { silent?: boolean; forceSaveBaseline?: boolean }) => {
      ok: boolean;
      totalApps: number;
      apps: Array<{ id: string; name: string; exec: string }>;
      newlyInstalledApps: Array<{ id: string; name: string }>;
      workspace: { gitRepos: Array<{ name: string }> };
    };
    findApp: (q: string) => { name: string; exec: string } | null;
  };
};

let prevLs: unknown;
let prevSettings: Record<string, unknown>;
let prevMemory: typeof store.data.memory;

beforeEach(() => {
  prevLs = (globalThis as Record<string, unknown>).localStorage;
  prevSettings = { ...store.settings };
  prevMemory = [...(store.data.memory || [])];
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
  });
});

afterEach(() => {
  store.setSettings(prevSettings);
  store.setData((d) => {
    d.memory = prevMemory;
  });
  if (prevLs === undefined) vi.unstubAllGlobals();
  else vi.stubGlobal("localStorage", prevLs);
});

describe("Gemini Live jako główny silnik rozmowy + narzędzia", () => {
  it("ustawia liveVoiceEngine=gemini przy migracji właściciela i zachowuje fallback na loop bez klucza", () => {
    ensureOwnerDefaultAutonomy();
    expect(store.settings.liveVoiceEngine).toBe("gemini");
    expect(
      pickLiveEngine({ geminiKey: "AIzaFakeKey123456", preference: "gemini", liveAccess: "confirmed" }),
    ).toBe("gemini");
    expect(
      pickLiveEngine({ geminiKey: "", preference: "gemini", liveAccess: "confirmed" }),
    ).toBe("loop");
  });

  it("wystawia assisted_login, self_add_capability, companion_curiosity_hub, pc_deep_radar i kontrolę kart w Gemini Live (Desktop)", () => {
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("assisted_login")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("self_add_capability")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("owner_autonomy_control")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("companion_curiosity_hub")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("pc_deep_radar")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("desktop_cursor_move")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("browser_tab_switch")).toBe(true);
    expect(riskOf("pc_deep_radar")).toBe("read");
  });
});

describe("Głęboka pamięć Live i protokół dopytywania ponad GPT Voice", () => {
  it("wstrzykuje wielowarstwową pamięć i regułę mistrzowskiego dopytywania bez sztampowych zakończeń", () => {
    store.setData((d) => {
      d.memory = [
        ...(d.memory || []),
        { id: "mem_t1", key: "hobby", value: "Budowa sterowników PWM 12 V", createdAt: 1, updatedAt: 1 },
      ];
    });
    const prompt = buildLiveConversationPrompt({ persona: "polymath", mode: "auto", compact: false });
    expect(prompt).toContain("PROTOKÓŁ MISTRZOWSKIEJ ROZMOWY I DOPYTYWANIA");
    expect(prompt).toContain("pc_deep_radar");
    expect(prompt).toContain("Budowa sterowników PWM 12 V");
  });

  it("autoCaptureLiveMemoryFact zapisuje deklaracje osobiste i odrzuca sekrety", () => {
    const added = autoCaptureLiveMemoryFact("Pracuję teraz nad nowym sterownikiem wentylatora ESP32");
    expect(added).toBe(true);
    expect(autoCaptureLiveMemoryFact("Pracuję teraz nad nowym sterownikiem wentylatora ESP32")).toBe(false);
    expect(autoCaptureLiveMemoryFact("Zapamiętaj że mój klucz to nvapi-1234567890abcdefgh")).toBe(false);
  });
});

describe("OmniReflex — kursor X/Y, pokaz Ghost AR i karty przeglądarki", () => {
  it("rozpoznaje przełączanie kart przeglądarki na żywym X11", () => {
    expect(parseOmniVoiceCommand("zmień kartę")).toMatchObject({ kind: "browser_tab", action: "next" });
    expect(parseOmniVoiceCommand("poprzednia karta")).toMatchObject({ kind: "browser_tab", action: "prev" });
    expect(parseOmniVoiceCommand("trzecia karta")).toMatchObject({ kind: "browser_tab", action: "index", index: 3 });
    expect(parseOmniVoiceCommand("przywróć kartę")).toMatchObject({ kind: "browser_tab", action: "reopen" });
    expect(parseOmniVoiceCommand("nowa karta")).toMatchObject({ kind: "hotkey", combo: "ctrl+t" });
    expect(parseOmniVoiceCommand("zamknij kartę")).toMatchObject({ kind: "hotkey", combo: "ctrl+w" });
  });

  it("rozpoznaje absolutne współrzędne kursora (px i %) oraz pokaz kursora Ghost AR", () => {
    expect(parseOmniVoiceCommand("przesuń kursor na 640 480")).toMatchObject({
      kind: "cursor_absolute",
      x: 640,
      y: 480,
      unit: "px",
    });
    expect(parseOmniVoiceCommand("kursor na 50% 50%")).toMatchObject({
      kind: "cursor_absolute",
      x: 50,
      y: 50,
      unit: "pct",
    });
    expect(parseOmniVoiceCommand("pokaz kursora")).toEqual({ kind: "cursor_showcase" });
  });
});

describe("Żywy Radar aplikacji i danych PC", () => {
  it("wykrywa nowo zainstalowaną aplikację .desktop między skanami", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-radar-test-"));
    try {
      const appDir = path.join(tmp, "apps");
      const binDir = path.join(tmp, "bin");
      const userData = path.join(tmp, "userdata");
      fs.mkdirSync(appDir, { recursive: true });
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(userData, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, "alpha.desktop"),
        "[Desktop Entry]\nType=Application\nName=AlphaCalc\nExec=alphacalc %U\nComment=Kalkulator\n",
      );

      const detected: string[] = [];
      const radar = radarMod.createPcKnowledgeRadar({
        homeDir: tmp,
        userDataDir: userData,
        appDirs: [appDir],
        binDirs: [binDir],
        dpkgLogPath: path.join(tmp, "no-dpkg.log"),
        onNewApps: (apps) => {
          for (const a of apps) detected.push(a.name);
        },
      });

      const first = radar.scan();
      expect(first.totalApps).toBe(1);
      expect(first.newlyInstalledApps).toEqual([]);

      fs.writeFileSync(
        path.join(appDir, "beta.desktop"),
        "[Desktop Entry]\nType=Application\nName=BetaEditor\nExec=betaeditor\nComment=Edytor\n",
      );
      const second = radar.scan();
      expect(second.totalApps).toBe(2);
      expect(second.newlyInstalledApps.map((a) => a.name)).toContain("BetaEditor");
      expect(detected).toContain("BetaEditor");
      expect(radar.findApp("beta")?.name).toBe("BetaEditor");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("nowe pliki src/ są w 100% zgodne z ES2019", () => {
    const files = [
      "src/lib/pcKnowledgeRadar.ts",
      "src/lib/liveConversationIntelligence.ts",
      "src/lib/omniReflex.ts",
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(content).not.toMatch(/\(\?<=|\(\?<!/);
      expect(content).not.toMatch(/\\p\{/);
      expect(content).not.toMatch(/\.replaceAll\(/);
      expect(content).not.toMatch(/\.at\(/);
    }
  });
});
