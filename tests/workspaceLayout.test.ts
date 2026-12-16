// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WorkspaceLayout from "../src/components/workspace/WorkspaceLayout";
import { resetWorkspaceStateForTests } from "../src/lib/workspaceState";

describe("JARVIS 7.0 — WorkspaceLayout i ResizablePane (P1)", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetWorkspaceStateForTests();
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1920 });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    flushSync(() => {
      root.unmount();
    });
    document.body.innerHTML = "";
    resetWorkspaceStateForTests();
  });

  it("1. renderuje 3 panele (left, main, right), bottom oraz wskaźnik zapisu", () => {
    flushSync(() => {
      root.render(
        React.createElement(
          WorkspaceLayout,
          {
            moduleId: "testMod",
            title: "Edytor Testowy",
            saveStatus: "dirty",
            left: React.createElement("div", null, "Panel Lewy"),
            right: React.createElement("div", null, "Panel Prawy"),
            bottom: React.createElement("div", null, "Panel Dolny"),
          },
          React.createElement("div", null, "Obszar Główny"),
        ),
      );
    });

    expect(host.textContent).toContain("Edytor Testowy");
    expect(host.textContent).toContain("Niezapisane zmiany");
    expect(host.textContent).toContain("Panel Lewy");
    expect(host.textContent).toContain("Obszar Główny");
    expect(host.textContent).toContain("Panel Prawy");
    expect(host.textContent).toContain("Panel Dolny");
  });

  it("2. zwija i rozwija panel boczny przyciskiem w headerze", () => {
    flushSync(() => {
      root.render(
        React.createElement(
          WorkspaceLayout,
          {
            moduleId: "collapseTest",
            title: "Moduł",
            leftLabel: "Drzewo",
            left: React.createElement("div", null, "Zawartość Drzewa"),
          },
          React.createElement("div", null, "Środek"),
        ),
      );
    });

    expect(host.textContent).toContain("Zawartość Drzewa");
    const btn = host.querySelector('button[aria-label="Drzewo"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    flushSync(() => {
      btn.click();
    });
    expect(host.textContent).not.toContain("Zawartość Drzewa");

    flushSync(() => {
      btn.click();
    });
    expect(host.textContent).toContain("Zawartość Drzewa");
  });

  it("3. separator ma poprawne atrybuty dostępności (role=separator, aria-orientation, aria-valuenow)", () => {
    flushSync(() => {
      root.render(
        React.createElement(
          WorkspaceLayout,
          {
            moduleId: "a11yTest",
            title: "Dostępność",
            left: React.createElement("div", null, "L"),
            bottom: React.createElement("div", null, "B"),
          },
          React.createElement("div", null, "M"),
        ),
      );
    });

    const seps = Array.from(host.querySelectorAll('[role="separator"]'));
    expect(seps.length).toBe(2);
    expect(seps[0].getAttribute("aria-orientation")).toBe("vertical");
    expect(Number(seps[0].getAttribute("aria-valuenow"))).toBeGreaterThan(0);
    expect(seps[1].getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("4. zmiana rozmiaru panelu klawiaturą (ArrowRight / ArrowLeft) aktualizuje aria-valuenow", () => {
    flushSync(() => {
      root.render(
        React.createElement(
          WorkspaceLayout,
          {
            moduleId: "kbdTest",
            title: "Klawiatura",
            left: React.createElement("div", null, "L"),
          },
          React.createElement("div", null, "M"),
        ),
      );
    });

    const sep = host.querySelector('[role="separator"]') as HTMLDivElement;
    const before = Number(sep.getAttribute("aria-valuenow"));
    flushSync(() => {
      sep.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    const after = Number(sep.getAttribute("aria-valuenow"));
    expect(after).toBe(before + 16);
  });

  it("5. WorkspaceLayout oraz ResizablePane nie używają klasy CSS .sheet", () => {
    flushSync(() => {
      root.render(
        React.createElement(WorkspaceLayout, { moduleId: "noSheet", title: "Czysto" }, React.createElement("div", null, "OK")),
      );
    });
    expect(host.querySelector(".sheet")).toBeNull();
    const layoutSrc = readFileSync(resolve(__dirname, "../src/components/workspace/WorkspaceLayout.tsx"), "utf8");
    const paneSrc = readFileSync(resolve(__dirname, "../src/components/workspace/ResizablePane.tsx"), "utf8");
    expect(layoutSrc).not.toMatch(/className=["`][^"`]*\bsheet\b/);
    expect(paneSrc).not.toMatch(/className=["`][^"`]*\bsheet\b/);
  });

  it("6. poniżej 1366 px prawy panel przechodzi w szufladę (.ows-drawer) otwieraną z toolbara", () => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1200 });
    flushSync(() => {
      root.render(
        React.createElement(
          WorkspaceLayout,
          {
            moduleId: "drawerTest",
            title: "Responsywny",
            rightLabel: "Inspektor",
            right: React.createElement("div", null, "Treść Inspektora"),
          },
          React.createElement("div", null, "Środek"),
        ),
      );
    });

    expect(host.querySelector(".ows-drawer")).toBeNull();
    const toggleBtn = host.querySelector('button[aria-label="Inspektor"]') as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();

    flushSync(() => {
      toggleBtn.click();
    });
    expect(host.querySelector(".ows-drawer")).not.toBeNull();
    expect(host.querySelector(".ows-drawer")?.textContent).toContain("Treść Inspektora");
  });
});
