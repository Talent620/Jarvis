// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React, { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

import ForgeWorkspace from "../src/components/ForgeWorkspace";
import ForgeEvolutionCenter from "../src/components/forge/ForgeEvolutionCenter";

const REPO_ROOT = path.resolve(__dirname, "..");

function mount(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  return {
    host,
    unmount: () => {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

function click(el: Element | null) {
  expect(el).not.toBeNull();
  flushSync(() => {
    (el as HTMLElement).click();
  });
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1440 });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("JARVIS Forge — Sovereign Matrix Workbench: Dostępność UI", () => {
  it("sprawdza, czy przyciski w ForgeEvolutionCenter mają minHeight >= 44px", () => {
    const {
      host: evolutionHost,
      unmount: evolutionUnmount,
    } = mount(createElement(ForgeEvolutionCenter, {
      evolutionTab: "backlog",
      onChangeTab: () => {},
      fixInput: "",
      onChangeFixInput: () => {},
      onSubmitFix: () => {},
      backlogItems: [],
      shadowCards: [],
      gapsList: [],
      genomeRules: [],
      opportunities: [],
      rejectedByCriticCount: 0,
      scanningOpps: false,
      daemonJobs: [],
      onShadowFeedback: () => {},
      onCrystallizeGap: () => {},
      onScanOpportunities: () => {},
      onPreviewOpportunity: () => {},
    }));

    const tabs = evolutionHost.querySelectorAll(".ots-bento-tab");
    tabs.forEach((tab) => {
      const minHeight = parseInt(getComputedStyle(tab).minHeight, 10);
    expect(minHeight).toBeGreaterThanOrEqual(44);
    });

    evolutionUnmount();
  });

  it("zapewnia, że główny przycisk akcji 'Zapisz do poprawy' ma minHeight >= 44px", () => {
    const {
      host: evolutionHost,
      unmount: evolutionUnmount,
    } = mount(createElement(ForgeEvolutionCenter, {
      evolutionTab: "backlog",
      onChangeTab: () => {},
      fixInput: "test",
      onChangeFixInput: () => {},
      onSubmitFix: () => {},
      backlogItems: [],
      shadowCards: [],
      gapsList: [],
      genomeRules: [],
      opportunities: [],
      rejectedByCriticCount: 0,
      scanningOpps: false,
      daemonJobs: [],
      onShadowFeedback: () => {},
      onCrystallizeGap: () => {},
      onScanOpportunities: () => {},
      onPreviewOpportunity: () => {},
    }));

    const submitBtn = evolutionHost.querySelector('[data-testid="ots-fix-submit-btn"]');
    expect(submitBtn).not.toBeNull();
    const minHeight = parseInt(getComputedStyle(submitBtn as Element).minHeight, 10);
    expect(minHeight).toBeGreaterThanOrEqual(44);

    evolutionUnmount();
  });
});

describe("JARVIS Forge — Sovereign Matrix Workbench: Okno Desktopowe Electron i Bezpieczeństwo", () => {
  it("konfiguruje niezależne okno #forge z zapisem geometrii, ready-to-show i twardym sandboxem", () => {
    const mainSrc = fs.readFileSync(path.join(REPO_ROOT, "electron/main.cjs"), "utf8");
    const preloadSrc = fs.readFileSync(path.join(REPO_ROOT, "electron/preload.cjs"), "utf8");

    expect(mainSrc).toContain("forge-window-state.json");
    expect(mainSrc).toContain("clampWindowBounds");
    expect(mainSrc).toContain("show: false");
    expect(mainSrc).toContain('win.once("ready-to-show", reveal)');
    expect(mainSrc).toContain('backgroundColor: "#050A09"');
    expect(mainSrc).toContain("contextIsolation: true");
    expect(mainSrc).toContain("nodeIntegration: false");
    expect(mainSrc).toContain("sandbox: true");
    expect(mainSrc).toContain("isTrustedIpc");
    expect(mainSrc).toContain('ipcMain.handle("jarvis:forge-window-control"');

    // Zamknięcie samego okna Forge NIE może zamykać głównego procesu JARVIS-a
    const closedIdx = mainSrc.indexOf('win.on("closed", () => {', mainSrc.indexOf("function openForgeWindow"));
    expect(closedIdx).toBeGreaterThan(-1);
    const closedBlock = mainSrc.slice(closedIdx, closedIdx + 360);
    expect(closedBlock).toContain("forgeWindow = null;");
    expect(closedBlock).not.toContain("app.quit()");
    expect(closedBlock).not.toContain("mainWindow.close()");

    // Wąski mostek preload
    expect(preloadSrc).toContain("openForgeWindow:");
    expect(preloadSrc).toContain("forgeWindowControl:");
    expect(preloadSrc).toContain("onForgeNavigate:");
    expect(preloadSrc).toContain("jarvis:forge-window-control");
    expect(preloadSrc).toContain("jarvis:forge-navigate");
  });
});

describe("JARVIS Forge — Sovereign Matrix Workbench: Nawigacja, Presety, Skala i Dialogi", () => {
  it("przełącza wszystkie 7 sekcji autonomicznej nawigacji lewego panelu", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      const checks: Array<[string, string]> = [
        ["forge-nav-missions", "forge-missions-view"],
        ["forge-nav-fleet", "forge-fleet-view"],
        ["forge-nav-review", "ots-zone-b-diff"],
        ["forge-nav-evidence", "ots-zone-a-ladder"],
        ["forge-nav-evolution", "ots-zone-c-evolution"],
        ["forge-nav-providers", "forge-providers-view"],
        ["forge-nav-overview", "forge-engines-grid"],
      ];

      for (const [navId, expectedId] of checks) {
        click(view.host.querySelector(`[data-testid="${navId}"]`));
        expect(view.host.querySelector(`[data-testid="${expectedId}"]`)).not.toBeNull();
      }
    } finally {
      view.unmount();
    }
  });

  it("obsługuje presety układu (FOCUS / ENGINEERING / MONITORING) oraz skalę UI (100% / 110% / 125%)", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      const root = view.host.querySelector(".forge-panel");
      expect(root).not.toBeNull();

      const patches: Array<Record<string, boolean>> = [];
      const onPreset = (e: Event) => {
        const d = (e as CustomEvent<{ moduleId: string; patch: Record<string, boolean> }>).detail;
        if (d && d.moduleId === "forge" && d.patch) patches.push(d.patch);
      };
      window.addEventListener("jarvis:pane-preset", onPreset);

      click(view.host.querySelector('[data-testid="forge-preset-focus"]'));
      click(view.host.querySelector('[data-testid="forge-preset-engineering"]'));
      click(view.host.querySelector('[data-testid="forge-preset-monitoring"]'));
      window.removeEventListener("jarvis:pane-preset", onPreset);

      expect(patches).toEqual([
        { leftCollapsed: true, rightCollapsed: true, bottomCollapsed: true },
        { leftCollapsed: false, rightCollapsed: false, bottomCollapsed: true },
        { leftCollapsed: false, rightCollapsed: false, bottomCollapsed: false },
      ]);

      click(view.host.querySelector('[data-testid="forge-scale-110"]'));
      expect(root!.classList.contains("is-scale-110")).toBe(true);
      click(view.host.querySelector('[data-testid="forge-scale-125"]'));
      expect(root!.classList.contains("is-scale-125")).toBe(true);
      expect(root!.classList.contains("is-scale-110")).toBe(false);
    } finally {
      view.unmount();
    }
  });

  it("przełącza zakładki inspektora kontekstowego, dolnego docka operacji i tryb pełnego ekranu docka", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      // Rozwiń wszystkie 3 panele przez preset MONITORING
      click(view.host.querySelector('[data-testid="forge-preset-monitoring"]'));

      for (const tab of ["mission", "agent", "file", "trace", "provider", "memory"]) {
        const btn = view.host.querySelector(`[data-testid="forge-inspector-tab-${tab}"]`);
        click(btn);
        expect(btn!.getAttribute("aria-selected")).toBe("true");
      }

      for (const tab of ["terminal", "tests", "logs", "trace", "json", "diagnostics"]) {
        const btn = view.host.querySelector(`[data-testid="forge-dock-tab-${tab}"]`);
        click(btn);
        expect(btn!.getAttribute("aria-selected")).toBe("true");
      }

      const dock = view.host.querySelector('[data-testid="forge-operations-dock"]');
      expect(dock).not.toBeNull();
      expect(dock!.classList.contains("is-maximized")).toBe(false);
      click(view.host.querySelector('[data-testid="forge-dock-maximize-btn"]'));
      expect(dock!.classList.contains("is-maximized")).toBe(true);
      click(view.host.querySelector('[data-testid="forge-dock-maximize-btn"]'));
      expect(dock!.classList.contains("is-maximized")).toBe(false);
    } finally {
      view.unmount();
    }
  });

  it("otwiera Paletę Poleceń skrótem Ctrl+Shift+P, filtruje wynik 'review' i nawiguje do Code Review", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      flushSync(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "P", ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      const palette = view.host.querySelector('[data-testid="forge-command-palette"]');
      expect(palette).not.toBeNull();

      const input = view.host.querySelector('[data-testid="forge-palette-input"]') as HTMLInputElement | null;
      expect(input).not.toBeNull();
      flushSync(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "review");
        input!.dispatchEvent(new Event("input", { bubbles: true }));
      });

      click(view.host.querySelector('[data-testid="forge-palette-item-nav-review"]'));
      expect(view.host.querySelector('[data-testid="ots-zone-b-diff"]')).not.toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("otwiera Centrum Powiadomień po kliknięciu forge-notify-btn", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      expect(view.host.querySelector('[data-testid="forge-notify-popover"]')).toBeNull();
      click(view.host.querySelector('[data-testid="forge-notify-btn"]'));
      expect(view.host.querySelector('[data-testid="forge-notify-popover"]')).not.toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("otwiera w Zadaniach zakładkę Słabe punkty i odkrycia AI z 4 pod-zakładkami", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      click(view.host.querySelector('[data-testid="forge-nav-missions"]'));
      click(view.host.querySelector('[data-testid="forge-missions-weakpoints-tab"]'));
      expect(view.host.querySelector('[data-testid="forge-weak-points-panel"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="wp-tab-errors"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="wp-tab-solutions"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="wp-tab-facts"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="wp-tab-ideas"]')).not.toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("otwiera zakładkę Projekty z podsumowaniem, przyciskami Nadzorcy i formularzem nowego projektu", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      click(view.host.querySelector('[data-testid="forge-nav-projects"]'));
      expect(view.host.querySelector('[data-testid="forge-projects-view"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-projects-verify-all-btn"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-projects-add-btn"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-new-project-form"]')).toBeNull();
      click(view.host.querySelector('[data-testid="forge-projects-add-btn"]'));
      expect(view.host.querySelector('[data-testid="forge-new-project-form"]')).not.toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("renderuje główny kokpit 1-klik, Radar na żywo, Rentgen Zmian X-Ray oraz przełącznik Apex Paid Omni-Router", () => {
    const view = mount(createElement(ForgeWorkspace, { standalone: true, onClose: () => {} }));
    try {
      click(view.host.querySelector('[data-testid="forge-nav-overview"]'));
      expect(view.host.querySelector('[data-testid="forge-primary-command-deck"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-mega-start-btn"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-self-heal-btn"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-live-radar-panel"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-harmony-thought-box"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-live-jarvis-sync-badge"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-live-changes-feed"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-pioneer-xray-panel"]')).not.toBeNull();
      expect(view.host.querySelector('[data-testid="forge-apex-cascade-panel"]')).toBeNull();
      click(view.host.querySelector('[data-testid="forge-apex-paid-router-toggle"]'));
      expect(view.host.querySelector('[data-testid="forge-apex-cascade-panel"]')).not.toBeNull();
    } finally {
      view.unmount();
    }
  });
});

describe("JARVIS Forge — Sovereign Matrix Workbench: Guardrails ES2019 i Zero-Blur CSS", () => {
  it("wszystkie pliki w src/components/forge/ są w 100% zgodne z ES2019 (Samsung S9 / Chrome 79)", () => {
    const dir = path.join(REPO_ROOT, "src/components/forge");
    const files = fs.readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(10);

    for (const file of files) {
      const content = fs.readFileSync(path.join(dir, file), "utf8");
      expect(content, `${file}: lookbehind (?<=`).not.toContain("(?<=");
      expect(content, `${file}: lookbehind (?<!`).not.toContain("(?<!");
      expect(content, `${file}: unicode property \\p{`).not.toMatch(/\\p\{/);
      expect(content, `${file}: .replaceAll(`).not.toContain(".replaceAll(");
      expect(content, `${file}: .at(`).not.toMatch(/\.at\(/);
    }
  });

  it("forgeMatrixFoundry.css zachowuje Zero-Blur, Zero-Oklab i brak selektorów :has() / :where()", () => {
    const css = fs.readFileSync(path.join(REPO_ROOT, "src/styles/forgeMatrixFoundry.css"), "utf8");
    const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(cssNoComments).toContain("--smw-bg-root: #050a09");
    expect(cssNoComments).toContain("--smw-accent: #32d989");
    expect(cssNoComments).not.toMatch(/backdrop-filter\s*:/i);
    expect(cssNoComments).not.toMatch(/\boklab\(/i);
    expect(cssNoComments).not.toMatch(/\boklch\(/i);
    expect(cssNoComments).not.toContain(":has(");
    expect(cssNoComments).not.toContain(":where(");
  });
});
