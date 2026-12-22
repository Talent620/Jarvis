// @vitest-environment jsdom
import React, { createElement } from "react";
import { readFileSync } from "node:fs";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import ForgeMasterControl from "../src/components/forge/ForgeMasterControl";
import type { ForgeProviderStatus, ForgeRunState } from "../src/lib/forgeClient";

function makeRun(patch: Partial<ForgeRunState> = {}): ForgeRunState {
  return {
    id: "forge-test-001",
    goal: "Dodaj panel sterowania misją",
    repoRoot: "/repo/jarvis",
    costPolicy: "zero_cost",
    status: "executing",
    phase: "executing",
    activeRole: "developer",
    activeExecutor: { provider: "nvidia", model: "qwen-coder", costTier: "free_api", reason: "test fixture" },
    progressPct: 42,
    iteration: 2,
    maxIterations: 8,
    repairCycle: 0,
    maxRepairCycles: 2,
    strategy: "direct_patch",
    strategiesTried: [],
    plan: [
      { id: "s1", title: "Implementacja panelu", role: "developer", status: "active" },
      { id: "s2", title: "Weryfikacja panelu", role: "verifier", status: "pending" },
    ],
    recentActions: [
      { at: "2026-12-22T11:53:46.857Z", role: "developer", type: "tool", text: "Zaktualizowano typy stanu Forge", ok: true },
    ],
    testResults: [{ command: "vitest run", ok: true, code: 0, durationMs: 1200, output: "PASS", at: "2026-12-22T11:53:46.857Z" }],
    modifiedFiles: [{ path: "src/components/forge/ForgeMasterControl.tsx", action: "modified", diff: "", bytes: 10, syntaxOk: true, updatedAt: "2026-12-22T11:53:46.857Z" }],
    problems: [],
    review: null,
    finalResult: null,
    providersUsed: ["gemini/gemini-flash", "nvidia/qwen-coder"],
    startedAt: "2026-12-22T11:50:00.000Z",
    updatedAt: "2026-12-22T11:53:46.857Z",
    finishedAt: null,
    ...patch,
  };
}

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

function renderControl(options: {
  activeRun?: ForgeRunState | null;
  providers?: ForgeProviderStatus[];
  onResume?: () => void;
  onPause?: () => void;
  onStop?: () => void;
  onShowDiff?: () => void;
  onShowLogs?: () => void;
  onShowAgents?: () => void;
  onShowTests?: () => void;
  onRollback?: () => void;
} = {}) {
  return mount(createElement(ForgeMasterControl, {
    activeRun: options.activeRun === undefined ? makeRun() : options.activeRun,
    providers: options.providers || [],
    branch: "feat/forge-control",
    onResume: options.onResume || (() => {}),
    onPause: options.onPause || (() => {}),
    onStop: options.onStop || (() => {}),
    onShowDiff: options.onShowDiff || (() => {}),
    onShowLogs: options.onShowLogs || (() => {}),
    onShowAgents: options.onShowAgents || (() => {}),
    onShowTests: options.onShowTests || (() => {}),
    onRollback: options.onRollback || (() => {}),
  }));
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("ForgeMasterControl", () => {
  it("renders real mission status, backend progress, route, quota and changed files", () => {
    const provider: ForgeProviderStatus = {
      id: "nvidia",
      label: "NVIDIA NIM",
      costTier: "free_api",
      protocol: "openai",
      status: "ready",
      statusReason: "ready",
      allowedInPolicy: true,
      defaultModel: "qwen-coder",
      contextChars: 32000,
      limitsNote: "Free tier",
      privacyNote: "Test",
      learnedScore: 0.9,
      rateLimit: { remainingRequests: "17", remainingTokens: "2000" },
    };
    const view = renderControl({ providers: [provider] });

    expect(view.host.querySelector('[data-testid="forge-master-control"]')).not.toBeNull();
    expect(view.host.textContent).toContain("PRACA AKTYWNA");
    expect(view.host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("42");
    expect(view.host.textContent).toContain("17 żądań pozostało");
    expect(view.host.textContent).toContain("gemini/gemini-flash → nvidia/qwen-coder");
    expect(view.host.textContent).toContain("src/components/forge/ForgeMasterControl.tsx");
    expect(view.host.textContent).toContain("0,00 PLN · tier free_api");
    view.unmount();
  });

  it("does not invent a status or progress value when there is no mission", () => {
    const view = renderControl({ activeRun: null });
    expect(view.host.textContent).toContain("BRAK MISJI");
    expect(view.host.textContent).toContain("UNKNOWN");
    expect(view.host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBeNull();
    expect((Array.from(view.host.querySelectorAll("button")).find((button) => button.textContent?.includes("WZNÓW MISJĘ")) as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  it("does not claim zero cost when the backend has no active executor cost tier", () => {
    const view = renderControl({ activeRun: makeRun({ activeExecutor: null }) });
    expect(view.host.textContent).toContain("Koszt: brak potwierdzenia");
    expect(view.host.textContent).not.toContain("0,00 PLN");
    view.unmount();
  });

  it("offers resume only for a paused checkpoint and wires the mission controls", () => {
    const onResume = vi.fn();
    const onPause = vi.fn();
    const onStop = vi.fn();
    const onShowDiff = vi.fn();
    const onShowLogs = vi.fn();
    const onShowAgents = vi.fn();
    const onShowTests = vi.fn();
    const onRollback = vi.fn();
    const view = renderControl({
      activeRun: makeRun({ status: "paused", phase: "paused", pauseReason: "time_limit" }),
      onResume,
      onPause,
      onStop,
      onShowDiff,
      onShowLogs,
      onShowAgents,
      onShowTests,
      onRollback,
    });

    expect(view.host.textContent).toContain("Brak aktywnego agenta");
    const click = (label: string) => {
      const button = Array.from(view.host.querySelectorAll("button")).find((item) => item.textContent?.includes(label));
      expect(button).toBeTruthy();
      flushSync(() => (button as HTMLButtonElement).click());
    };

    click("WZNÓW MISJĘ");
    click("PODGLĄD DIFF");
    click("LOGI");
    click("AGENTY");
    click("TESTY");
    click("ROLLBACK");

    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onPause).not.toHaveBeenCalled();
    expect(onStop).not.toHaveBeenCalled();
    expect(onShowDiff).toHaveBeenCalledTimes(1);
    expect(onShowLogs).toHaveBeenCalledTimes(1);
    expect(onShowAgents).toHaveBeenCalledTimes(1);
    expect(onShowTests).toHaveBeenCalledTimes(1);
    expect(onRollback).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("shows the saved approval decision and keeps resume disabled while approval is required", () => {
    const onResume = vi.fn();
    const view = renderControl({
      activeRun: makeRun({
        status: "waiting_approval",
        phase: "waiting_approval",
        pendingDecision: {
          required: true,
          kind: "budget_limit",
          title: "Wymagana decyzja właściciela",
          reason: "Dostępny bezpłatny limit został wyczerpany.",
          options: ["resume", "cancel"],
        },
      }),
      onResume,
    });
    const resume = Array.from(view.host.querySelectorAll("button")).find((button) => button.textContent?.includes("WZNÓW MISJĘ")) as HTMLButtonElement;

    expect(view.host.textContent).toContain("Wymagana decyzja właściciela");
    expect(view.host.textContent).toContain("Dostępny bezpłatny limit został wyczerpany.");
    expect(resume.disabled).toBe(true);
    expect(onResume).not.toHaveBeenCalled();
    view.unmount();
  });

  it("allows a paused time-limit checkpoint to resume when the backend offers resume", () => {
    const onResume = vi.fn();
    const view = renderControl({
      activeRun: makeRun({
        status: "paused",
        phase: "paused",
        pendingDecision: {
          required: true,
          kind: "time_limit",
          title: "Przekroczono limit czasu zadania",
          reason: "Postęp zapisano na checkpoincie.",
          options: ["resume", "rollback"],
        },
      }),
      onResume,
    });
    const resume = Array.from(view.host.querySelectorAll("button")).find((button) => button.textContent?.includes("WZNÓW MISJĘ")) as HTMLButtonElement;

    expect(view.host.textContent).toContain("Możesz wznowić zapisany checkpoint.");
    expect(resume.disabled).toBe(false);
    flushSync(() => resume.click());
    expect(onResume).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("allows a blocked run to resume only when the backend offers resume", () => {
    const onResume = vi.fn();
    const view = renderControl({
      activeRun: makeRun({
        status: "blocked",
        phase: "blocked",
        pendingDecision: {
          required: true,
          kind: "no_free_provider",
          title: "Brak dostępnego darmowego modelu",
          reason: "Skonfiguruj lokalny model i wznów checkpoint.",
          options: ["configure_free_provider", "resume", "rollback"],
        },
      }),
      onResume,
    });
    const resume = Array.from(view.host.querySelectorAll("button")).find((button) => button.textContent?.includes("WZNÓW MISJĘ")) as HTMLButtonElement;

    expect(view.host.textContent).toContain("Możesz wznowić po rozwiązaniu blokady.");
    expect(resume.disabled).toBe(false);
    flushSync(() => resume.click());
    expect(onResume).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("keeps the control and action labels available at the requested desktop widths", () => {
    const responsiveCss = readFileSync("src/styles/forgeSovereign.css", "utf8");
    expect(responsiveCss).toContain("@media (max-width: 1440px)");
    expect(responsiveCss).toContain("@media (max-width: 760px)");
    for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: viewport.width });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: viewport.height });
      const view = renderControl();
      expect(view.host.querySelector('[data-testid="forge-master-control"]')).not.toBeNull();
      expect(view.host.textContent).toContain("ZATRZYMAJ");
      expect(view.host.textContent).toContain("ROLLBACK");
      view.unmount();
    }
  });
});
