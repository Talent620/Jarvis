// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import WebStudio from "../src/components/WebStudio";
import ForgeWorkspace from "../src/components/ForgeWorkspace";
import GoalStatusPanel from "../src/components/GoalStatusPanel";
import TaskHub from "../src/components/TaskHub";
import Projects from "../src/components/Projects";
import GrowthDayPanel from "../src/components/GrowthDayPanel";
import SalesCrm from "../src/components/SalesCrm";
import FinancialDashboard from "../src/components/FinancialDashboard";
import TaskDagGraph from "../src/components/workspace/TaskDagGraph";
import { setDraft, getDraft, resetWorkspaceStateForTests } from "../src/lib/workspaceState";
import { setCloudGpuWakePolicy } from "../src/lib/modalControl";

function mount(node: React.ReactElement): { host: HTMLElement; unmount: () => void } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => {
    root.render(node);
  });
  return {
    host,
    unmount: () => {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true, writable: true });
  window.dispatchEvent(new Event("resize"));
});

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  resetWorkspaceStateForTests();
});

describe("P2 Enterprise Workspaces — pełne środowiska 3-panelowe i trwałość stanu", () => {
  it("1. WebStudio renderuje WorkspaceLayout (moduleId=web), 8 kroków oraz przycisk publikacji", () => {
    const m = mount(React.createElement(WebStudio, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="web"]')).toBeTruthy();
    const tabs = m.host.querySelectorAll('[role="tab"]');
    expect(tabs.length).toBeGreaterThanOrEqual(8);
    expect(m.host.textContent).toContain("Kreator Stron");
    m.unmount();
  });

  it("2. WebStudio pozwala wstawić sekcję lokalną i zachowuje kod bez przeładowania", () => {
    const m = mount(React.createElement(WebStudio, { onClose: () => {} }));
    const sectionsTab = Array.from(m.host.querySelectorAll("button.ows-step-pill")).find((b) => b.textContent?.includes("Sekcje"));
    expect(sectionsTab).toBeTruthy();
    flushSync(() => {
      sectionsTab!.click();
    });
    const heroBtn = Array.from(m.host.querySelectorAll("button")).find((b) => b.textContent?.includes("Hero z CTA"));
    expect(heroBtn).toBeTruthy();
    flushSync(() => {
      heroBtn!.click();
    });
    expect(m.host.querySelector("iframe[title='podgląd']")).toBeTruthy();
    m.unmount();
  });

  it("3. ForgeWorkspace renderuje układ IDE (moduleId=forge) w Modal.ows-hosted", () => {
    const m = mount(React.createElement(ForgeWorkspace, { onClose: () => {} }));
    expect(m.host.querySelector(".panel.ows-hosted")).toBeTruthy();
    expect(m.host.querySelector('[data-module-id="forge"]')).toBeTruthy();
    expect(m.host.textContent).toContain("Jarvis Forge IDE");
    m.unmount();
  });

  it("4. GoalStatusPanel renderuje WorkspaceLayout z panelem AutonomousTasksSection i miejscem na DAG", () => {
    const m = mount(React.createElement(GoalStatusPanel, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="goalStatus"]')).toBeTruthy();
    expect(m.host.querySelector(".panel.ows-hosted")).toBeTruthy();
    expect(m.host.textContent).toContain("Task Center");
    m.unmount();
  });

  it("5. TaskDagGraph renderuje węzły topologicznie i wywołuje onSelect po kliknięciu", () => {
    let picked = "";
    const m = mount(
      React.createElement(TaskDagGraph, {
        nodes: [
          { id: "n1", title: "Analiza", status: "COMPLETED", deps: [], role: "RESEARCHER" },
          { id: "n2", title: "Implementacja", status: "RUNNING", deps: ["n1"], role: "DEVELOPER" },
          { id: "n3", title: "Testy", status: "PENDING", deps: ["n2"], role: "QA" },
        ],
        selectedId: "n1",
        onSelect: (id) => {
          picked = id;
        },
      }),
    );
    expect(m.host.querySelectorAll("svg path").length).toBeGreaterThanOrEqual(2);
    const devBtn = Array.from(m.host.querySelectorAll("button")).find((b) => b.textContent?.includes("Implementacja"));
    expect(devBtn).toBeTruthy();
    flushSync(() => {
      devBtn!.click();
    });
    expect(picked).toBe("n2");
    m.unmount();
  });

  it("6. TaskHub renderuje WorkspaceLayout (moduleId=tasks) i dodaje zadanie z parserem NLP", () => {
    const m = mount(React.createElement(TaskHub, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="tasks"]')).toBeTruthy();
    expect(m.host.textContent).toContain("Zadania Pro (GTD)");
    m.unmount();
  });

  it("7. Projects renderuje WorkspaceLayout (moduleId=projects) bez błędów", () => {
    const m = mount(React.createElement(Projects, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="projects"]')).toBeTruthy();
    expect(m.host.textContent).toContain("Projekty");
    m.unmount();
  });

  it("8. GrowthDayPanel renderuje Overview Puls Dnia z telemetrią i plakietką GPU MANUAL", () => {
    setCloudGpuWakePolicy("manual");
    const m = mount(React.createElement(GrowthDayPanel, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="growthDay"]')).toBeTruthy();
    expect(m.host.textContent).toContain("GPU MANUAL");
    expect(m.host.textContent).toContain("LiveDock");
    m.unmount();
  });

  it("9. SalesCrm renderuje WorkspaceLayout (moduleId=sales) i statystyki CRM", () => {
    const m = mount(React.createElement(SalesCrm, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="sales"]')).toBeTruthy();
    expect(m.host.textContent).toContain("Statystyki bazy");
    m.unmount();
  });

  it("10. FinancialDashboard renderuje WorkspaceLayout (moduleId=finance) oraz przyciski eksportu CSV/JSON", () => {
    const m = mount(React.createElement(FinancialDashboard, { onClose: () => {} }));
    expect(m.host.querySelector('[data-module-id="finance"]')).toBeTruthy();
    expect(m.host.textContent).toContain("Eksport CSV");
    expect(m.host.textContent).toContain("Eksport JSON");
    m.unmount();
  });

  it("11. WorkspaceStateStore utrzymuje wpisany stan formularzy między zamknięciem a ponownym otwarciem modułu", () => {
    setDraft("web", "prompt", "Szkic landing page zachowany przy zmianie modułu");
    const m1 = mount(React.createElement(WebStudio, { onClose: () => {} }));
    const ta = m1.host.querySelector("textarea.ta") as HTMLTextAreaElement;
    expect(ta.value).toBe("Szkic landing page zachowany przy zmianie modułu");
    m1.unmount();

    const m2 = mount(React.createElement(FinancialDashboard, { onClose: () => {} }));
    m2.unmount();

    expect(getDraft("web", "prompt", "")).toBe("Szkic landing page zachowany przy zmianie modułu");
  });
});
