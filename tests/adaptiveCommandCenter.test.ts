import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LAYOUT_LIMITS,
  LAYOUT_PRESETS,
  addSplitPane,
  applyLayoutPreset,
  applyNamedLayoutProfile,
  deleteNamedLayoutProfile,
  exportAdaptiveLayoutJson,
  flushAdaptiveLayoutNow,
  getAdaptiveLayout,
  importAdaptiveLayoutJson,
  removeSplitPane,
  resetAdaptiveLayoutForTests,
  resetAdaptiveLayoutToDefaults,
  resizeSplitBoundary,
  restorePreviousDimensions,
  saveNamedLayoutProfile,
  setBottomPanelHeight,
  setLeftMenuMode,
  setLeftMenuWidth,
  setModuleHidden,
  setRightPanelWidth,
  setSplitEnabled,
  setSplitPaneModule,
  swapSplitPanes,
  toggleFocusPreset,
  toggleNavCategoryCollapsed,
  updateLayoutPrefs,
} from "../src/lib/adaptiveLayout";
import { NAV_CATEGORIES, NAV_ITEMS, filterNavItems, normalizePlSearch } from "../src/lib/navHierarchy";
import { evaluateRealModuleStatus, explainErrorForHuman, getModuleHelp } from "../src/lib/moduleHelpCatalog";

const ROOT = resolve(__dirname, "..");
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8");

describe("JARVIS Adaptive Command Center — Silnik układu, nawigacja, pomoc i ES2019", () => {
  const mem = new Map<string, string>();

  beforeEach(() => {
    mem.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    });
    vi.useFakeTimers();
    resetAdaptiveLayoutForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("1. domyślny preset Standard ukrywa prawy i dolny panel oraz nie marnuje przestrzeni bocznej", () => {
    const cfg = getAdaptiveLayout();
    expect(cfg.preset).toBe("standard");
    expect(cfg.rightOpen).toBe(false);
    expect(cfg.bottomOpen).toBe(false);
    expect(cfg.split.enabled).toBe(false);
  });

  it("2. wszystkie 7 presetów (Focus..Custom) stosuje oczekiwane układy paneli", () => {
    expect(LAYOUT_PRESETS.length).toBe(7);

    const focus = applyLayoutPreset("focus");
    expect(focus.leftMode).toBe("icons");
    expect(focus.rightOpen).toBe(false);
    expect(focus.prefs.showQuickActionsBar).toBe(false);

    const operator = applyLayoutPreset("operator");
    expect(operator.rightOpen).toBe(true);
    expect(operator.rightTab).toBe("desktop");

    const mission = applyLayoutPreset("mission");
    expect(mission.split.enabled).toBe(true);
    expect(mission.rightOpen).toBe(true);
    expect(mission.bottomOpen).toBe(true);

    const research = applyLayoutPreset("research");
    expect(research.split.enabled).toBe(true);
    expect(research.split.panes.length).toBe(2);

    const dev = applyLayoutPreset("developer");
    expect(dev.bottomOpen).toBe(true);
    expect(dev.rightTab).toBe("diagnostics");
  });

  it("3. klampuje wymiary lewego/prawego/dolnego panelu i zapamiętuje poprzednie wymiary", () => {
    setLeftMenuWidth(999);
    expect(getAdaptiveLayout().leftWidth).toBe(LAYOUT_LIMITS.leftMax);
    setLeftMenuWidth(40);
    expect(getAdaptiveLayout().leftWidth).toBe(LAYOUT_LIMITS.leftMin);

    setRightPanelWidth(1000);
    expect(getAdaptiveLayout().rightWidth).toBe(LAYOUT_LIMITS.rightMax);

    setBottomPanelHeight(20);
    expect(getAdaptiveLayout().bottomHeight).toBe(LAYOUT_LIMITS.bottomMin);

    applyLayoutPreset("standard");
    setLeftMenuWidth(320);
    applyLayoutPreset("focus");
    restorePreviousDimensions();
    expect(getAdaptiveLayout().leftWidth).toBe(320);
  });

  it("4. obsługuje Split-View 2- i 3-panelowy: dodawanie, zmiana modułu, zamiana miejscami i proporcje", () => {
    setSplitEnabled(true, "tasks");
    expect(getAdaptiveLayout().split.enabled).toBe(true);
    expect(getAdaptiveLayout().split.panes.length).toBe(1);

    addSplitPane("plan");
    expect(getAdaptiveLayout().split.panes.length).toBe(2);
    expect(getAdaptiveLayout().split.panes.map((p) => p.module)).toEqual(["tasks", "plan"]);

    swapSplitPanes(0, 1);
    expect(getAdaptiveLayout().split.panes.map((p) => p.module)).toEqual(["plan", "tasks"]);

    const beforeMain = getAdaptiveLayout().split.mainRatio;
    resizeSplitBoundary(0, 120, 1200);
    expect(getAdaptiveLayout().split.mainRatio).toBeGreaterThan(beforeMain);

    setSplitPaneModule(1, "diagnostics");
    expect(getAdaptiveLayout().split.panes[1].module).toBe("diagnostics");

    removeSplitPane(0);
    expect(getAdaptiveLayout().split.panes.length).toBe(1);
    expect(getAdaptiveLayout().split.panes[0].module).toBe("diagnostics");
  });

  it("5. zapisuje, ładuje i usuwa własne nazwane profile układów oraz obsługuje eksport/import JSON", () => {
    setLeftMenuWidth(308);
    setRightPanelWidth(420);
    const prof = saveNamedLayoutProfile("Tryb Analityczny");
    expect(prof).toBeTruthy();

    resetAdaptiveLayoutToDefaults();
    expect(getAdaptiveLayout().leftWidth).toBe(244);

    const applied = applyNamedLayoutProfile(prof!.id);
    expect(applied).toBe(true);
    expect(getAdaptiveLayout().leftWidth).toBe(308);
    expect(getAdaptiveLayout().rightWidth).toBe(420);

    const exported = exportAdaptiveLayoutJson();
    resetAdaptiveLayoutToDefaults();
    const imp = importAdaptiveLayoutJson(exported);
    expect(imp.ok).toBe(true);
    expect(getAdaptiveLayout().leftWidth).toBe(308);

    deleteNamedLayoutProfile(prof!.id);
    expect(getAdaptiveLayout().profiles.length).toBe(0);
  });

  it("6. trwały zapis w localStorage przechowuje układ i zwinięte kategorie po resecie pamięci RAM", () => {
    setLeftMenuMode("hidden");
    toggleNavCategoryCollapsed("desktop");
    setModuleHidden("iotHub", true);
    updateLayoutPrefs({ textScale: "lg", density: "spacious" });
    flushAdaptiveLayoutNow();

    // Symulacja ponownego uruchomienia (odczyt z localStorage)
    const raw = mem.get("jarvis.adaptive.layout.v3");
    expect(raw).toBeTruthy();
    const imp = importAdaptiveLayoutJson(raw!);
    expect(imp.ok).toBe(true);
    expect(getAdaptiveLayout().leftMode).toBe("hidden");
    expect(getAdaptiveLayout().nav.collapsedCategories.desktop).toBe(true);
    expect(getAdaptiveLayout().nav.hiddenModules).toContain("iotHub");
    expect(getAdaptiveLayout().prefs.textScale).toBe("lg");
    expect(getAdaptiveLayout().prefs.density).toBe("spacious");
  });

  it("7. toggleFocusPreset przełącza Focus <-> poprzedni układ", () => {
    applyLayoutPreset("operator");
    expect(getAdaptiveLayout().rightOpen).toBe(true);
    toggleFocusPreset();
    expect(getAdaptiveLayout().preset).toBe("focus");
    expect(getAdaptiveLayout().rightOpen).toBe(false);
    toggleFocusPreset();
    expect(getAdaptiveLayout().rightOpen).toBe(true);
  });

  it("8. hierarchia nawigacji ma 6 kategorii i wyszukiwanie ignoruje polskie znaki oraz ukryte moduły", () => {
    expect(NAV_CATEGORIES.length).toBe(6);
    expect(normalizePlSearch("Pamięć i Żółć")).toBe("pamiec i zolc");

    const found = filterNavItems(NAV_ITEMS, "pamiec", { desktopEnv: true });
    expect(found.some((i) => i.id === "memory")).toBe(true);

    const hidden = filterNavItems(NAV_ITEMS, "", { desktopEnv: true, hiddenModules: ["iotHub"] });
    expect(hidden.some((i) => i.id === "iotHub")).toBe(false);
  });

  it("9. katalog pomocy podaje rzetelne opisy, bezpieczny przykład, realny status i tłumaczy błędy", () => {
    const help = getModuleHelp("browserOperator");
    expect(help.requirements.length).toBeGreaterThan(0);
    expect(help.permissions.length).toBeGreaterThan(0);
    expect(help.safeExample?.label).toBeTruthy();

    const stWeb = evaluateRealModuleStatus("browserOperator", { hasBrain: true, isDesktop: false, colabOnline: false });
    expect(stWeb.health).toBe("desktop_only");

    const stNoBrain = evaluateRealModuleStatus("chat", { hasBrain: false, isDesktop: true, colabOnline: false });
    expect(stNoBrain.health).toBe("needs_config");

    const err401 = explainErrorForHuman("HTTP 401 unauthorized api key invalid");
    expect(err401.remedy).toContain("Ustawienia");
  });

  it("10. wszystkie nowe pliki TS/TSX/CSS spełniają strażniki ES2019 i Intel HD 2500 (bez blur, :has, lookbehind)", () => {
    const codeFiles = [
      "src/lib/adaptiveLayout.ts",
      "src/lib/navHierarchy.ts",
      "src/lib/moduleHelpCatalog.ts",
      "src/components/workspace/ResizeSplitter.tsx",
      "src/components/workspace/ModuleHelpDrawer.tsx",
      "src/components/workspace/ExecutionPipelineBar.tsx",
      "src/components/workspace/ContextInspectorPanel.tsx",
      "src/components/workspace/BottomWorkbenchDrawer.tsx",
      "src/components/workspace/AdaptiveUiPersonalization.tsx",
      "src/components/CommandRail.tsx",
      "src/components/SplitWorkspace.tsx",
    ];
    for (const f of codeFiles) {
      const s = read(f);
      expect(s, f).not.toMatch(/\(\?<[=!]/);
      expect(s, f).not.toMatch(/\\p\{/);
      expect(s, f).not.toMatch(/\.replaceAll\(/);
      expect(s, f).not.toMatch(/\.at\(/);
      expect(s, f).not.toMatch(/className=["`][^"`]*\bsheet\b/);
    }
    const css = read("src/styles/adaptiveCommandCenter.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/backdrop-filter\s*:\s*blur/i);
    expect(css).not.toMatch(/:has\(|:where\(/);
  });
});
