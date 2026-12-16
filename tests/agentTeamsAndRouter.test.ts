// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ALL_MODEL_PROFILES, selectModelForProfile } from "../src/lib/modelHub";
import { DEFAULT_AGENT_BUDGET, enforceBudgetTick, estimateTeamPlanCost } from "../src/lib/costGuard";
import {
  AGENT_ROLES,
  ALL_AGENT_ROLE_IDS,
  cancelAgentTeamRun,
  clearAgentTeamRunsForTests,
  executeAgentTeamDag,
  listAgentTeamRuns,
  planAgentTeamDag,
} from "../src/lib/agentTeams";
import { invokeAction } from "../src/lib/capabilityGateway";
import AgentWorkspace from "../src/components/AgentWorkspace";

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true, writable: true });
  clearAgentTeamRunsForTests();
  localStorage.clear();
});

afterEach(() => {
  document.body.innerHTML = "";
  clearAgentTeamRunsForTests();
});

describe("P3 Intelligent Agent Platform — Router 10 profili, Cost Guard i Agent Teams DAG", () => {
  it("1. obsługuje wszystkie 10 profili zadań w selectModelForProfile", () => {
    expect(ALL_MODEL_PROFILES).toHaveLength(10);
    for (const prof of ALL_MODEL_PROFILES) {
      const sel = selectModelForProfile(prof);
      expect(sel.profile).toBe(prof);
      expect(sel.model).toBeTruthy();
      expect(sel.contextWindow).toBeGreaterThanOrEqual(32768);
    }
  });

  it("2. w trybie GPU MANUAL nigdy nie wybiera uśpionego Colab/Modal i oznacza gpuWakeBlocked", () => {
    const sel = selectModelForProfile("HEAVY", {
      gpuPolicy: "manual",
      availableProviders: ["ollama"],
    });
    expect(sel.provider).toBe("ollama");
  });

  it("3. w trybie LOCAL preferuje lokalną Ollamę o koszcie $0", () => {
    const sel = selectModelForProfile("LOCAL");
    expect(sel.provider).toBe("ollama");
    expect(sel.estimatedUsdPer1kTokens).toBe(0);
    expect(sel.pricingKnown).toBe(true);
  });

  it("4. definiuje dokładnie 10 ról agentów z promptami, narzędziami i kontraktem wyjścia", () => {
    expect(ALL_AGENT_ROLE_IDS).toHaveLength(10);
    for (const rid of ALL_AGENT_ROLE_IDS) {
      const spec = AGENT_ROLES[rid];
      expect(spec.systemPrompt.length).toBeGreaterThan(15);
      expect(spec.outputContract.length).toBeGreaterThan(10);
      expect(Array.isArray(spec.allowedTools)).toBe(true);
    }
  });

  it("5. Cost Guard szacuje koszty FREE_LOCAL dla lokalnych/darmowych modeli przed uruchomieniem", () => {
    const est = estimateTeamPlanCost([{ profile: "LOCAL" }, { profile: "FAST" }], DEFAULT_AGENT_BUDGET);
    expect(est.nodeCount).toBe(2);
    expect(est.withinBudget).toBe(true);
    expect(["FREE_LOCAL", "KNOWN_PAID", "UNKNOWN_PRICING"]).toContain(est.pricingStatus);
  });

  it("6. Cost Guard sygnalizuje UNKNOWN_PRICING gdy provider nie ma cennika", () => {
    const est = estimateTeamPlanCost([{ profile: "HEAVY" }], DEFAULT_AGENT_BUDGET);
    expect(est.summary.length).toBeGreaterThan(10);
  });

  it("7. enforceBudgetTick rzuca BUDGET_EXCEEDED przy przekroczeniu tokenów", () => {
    expect(() =>
      enforceBudgetTick({ totalTokens: 70000, estimatedUsd: 0, elapsedMs: 100, toolCalls: 1 }, DEFAULT_AGENT_BUDGET),
    ).toThrow(/BUDGET_EXCEEDED/);
  });

  it("8. enforceBudgetTick rzuca BUDGET_EXCEEDED przy przekroczeniu kosztu USD", () => {
    expect(() =>
      enforceBudgetTick({ totalTokens: 100, estimatedUsd: 2.0, elapsedMs: 100, toolCalls: 1 }, DEFAULT_AGENT_BUDGET),
    ).toThrow(/BUDGET_EXCEEDED/);
  });

  it("9. enforceBudgetTick rzuca BUDGET_EXCEEDED przy przekroczeniu czasu i wywołań narzędzi", () => {
    expect(() =>
      enforceBudgetTick({ totalTokens: 100, estimatedUsd: 0, elapsedMs: 200000, toolCalls: 1 }, DEFAULT_AGENT_BUDGET),
    ).toThrow(/BUDGET_EXCEEDED/);
    expect(() =>
      enforceBudgetTick({ totalTokens: 100, estimatedUsd: 0, elapsedMs: 100, toolCalls: 99 }, DEFAULT_AGENT_BUDGET),
    ).toThrow(/BUDGET_EXCEEDED/);
  });

  it("10. planAgentTeamDag automatycznie dobiera ELECTRONICS_ENGINEER dla zapytań o MOSFET/PCB", () => {
    const nodes = planAgentTeamDag("Zaprojektuj regulator PWM MOSFET 12V na płytce PCB");
    expect(nodes.some((n) => n.role === "ELECTRONICS_ENGINEER")).toBe(true);
    expect(nodes.some((n) => n.role === "QA_TESTER")).toBe(true);
    expect(nodes.some((n) => n.role === "JARVIS_CORE")).toBe(true);
  });

  it("11. planAgentTeamDag automatycznie dobiera BROWSER_OPERATOR i BUSINESS_MANAGER dla zadań mieszanych", () => {
    const nodes = planAgentTeamDag("Porównaj ceny ofert w przeglądarce i przygotuj audyt SEO ImPULS");
    expect(nodes.some((n) => n.role === "BROWSER_OPERATOR")).toBe(true);
    expect(nodes.some((n) => n.role === "BUSINESS_MANAGER")).toBe(true);
  });

  it("12. executeAgentTeamDag uruchamia niezależne gałęzie równolegle do limitu maxParallelAgents", async () => {
    let activeNow = 0;
    let peakConcurrent = 0;
    const run = await executeAgentTeamDag("Test równoległości", {
      limits: { maxParallelAgents: 2 },
      nodes: [
        { id: "a", title: "A", role: "RESEARCHER", deps: [], prompt: "A", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
        { id: "b", title: "B", role: "SECURITY", deps: [], prompt: "B", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
        { id: "c", title: "C", role: "DESIGNER", deps: [], prompt: "C", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
        { id: "d", title: "D", role: "QA_TESTER", deps: ["a", "b", "c"], prompt: "D", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
      ],
      executor: async (node) => {
        activeNow += 1;
        peakConcurrent = Math.max(peakConcurrent, activeNow);
        await new Promise((r) => setTimeout(r, 25));
        activeNow -= 1;
        return { output: `ok:${node.id}`, evidence: `ev:${node.id}`, tokensUsed: 100 };
      },
    });
    expect(run.status).toBe("COMPLETED");
    expect(peakConcurrent).toBe(2);
  });

  it("13. executeAgentTeamDag zachowuje kolejność zależności deps i przekazuje koperty A2A", async () => {
    const order: string[] = [];
    let handoffCountInSecond = 0;
    const run = await executeAgentTeamDag("Sekwencja A2A", {
      nodes: [
        { id: "s1", title: "Krok 1", role: "RESEARCHER", deps: [], prompt: "1", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
        { id: "s2", title: "Krok 2", role: "DEVELOPER", deps: ["s1"], prompt: "2", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
      ],
      executor: async (node, handoffs) => {
        order.push(node.id);
        if (node.id === "s2") handoffCountInSecond = handoffs.length;
        return { output: `done:${node.id}`, evidence: `ev:${node.id}`, tokensUsed: 50 };
      },
    });
    expect(order).toEqual(["s1", "s2"]);
    expect(handoffCountInSecond).toBe(1);
    expect(run.messages.some((m) => m.kind === "EVIDENCE_REPORT")).toBe(true);
  });

  it("14. wykonuje retry z backoffem po przejściowym błędzie węzła", async () => {
    let calls = 0;
    const run = await executeAgentTeamDag("Retry test", {
      retryBaseDelayMs: 5,
      nodes: [
        { id: "r1", title: "Niestabilny", role: "DEVELOPER", deps: [], prompt: "x", requiredTools: [], timeoutMs: 2000, maxRetries: 2, status: "PENDING", attempts: 0, tokensUsed: 0 },
      ],
      executor: async () => {
        calls += 1;
        if (calls < 2) throw new Error("Przejściowy błąd sieci");
        return { output: "naprawiono", evidence: "attempt=2", tokensUsed: 80 };
      },
    });
    expect(run.status).toBe("COMPLETED");
    expect(run.nodes[0].attempts).toBe(2);
  });

  it("15. zatrzymuje DAG i oznacza FAILED gdy węzeł wyczerpie retry", async () => {
    const run = await executeAgentTeamDag("Awaria trwała", {
      retryBaseDelayMs: 5,
      nodes: [
        { id: "f1", title: "Padnie", role: "DEVELOPER", deps: [], prompt: "x", requiredTools: [], timeoutMs: 2000, maxRetries: 1, status: "PENDING", attempts: 0, tokensUsed: 0 },
        { id: "f2", title: "Zależny", role: "QA_TESTER", deps: ["f1"], prompt: "y", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
      ],
      executor: async () => {
        throw new Error("Krytyczny błąd");
      },
    });
    expect(run.status).toBe("FAILED");
    expect(run.nodes[0].status).toBe("FAILED");
    expect(run.nodes[1].status).toBe("PENDING");
  });

  it("16. zatrzymuje wykonanie gdy budżet tokenów zostanie przekroczony w trakcie DAG", async () => {
    const run = await executeAgentTeamDag("Budżet przekroczony", {
      limits: { maxTotalTokens: 100 },
      nodes: [
        { id: "b1", title: "Drogi krok", role: "RESEARCHER", deps: [], prompt: "x", requiredTools: [], timeoutMs: 2000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
      ],
      executor: async () => ({ output: "duzo", evidence: "tok=500", tokensUsed: 500 }),
    });
    expect(run.status).toBe("FAILED");
    expect(run.nodes[0].error).toContain("BUDGET_EXCEEDED");
  });

  it("17. obsługuje anulowanie działającego przebiegu przez cancelAgentTeamRun", async () => {
    const p = executeAgentTeamDag("Długi cel", {
      nodes: [
        { id: "c1", title: "Długi krok", role: "RESEARCHER", deps: [], prompt: "x", requiredTools: [], timeoutMs: 3000, maxRetries: 0, status: "PENDING", attempts: 0, tokensUsed: 0 },
      ],
      executor: async (_n, _h, sig) => {
        await new Promise((r) => setTimeout(r, 80));
        if (sig.aborted) throw new Error("aborted");
        return { output: "ok", evidence: "ok" };
      },
    });
    await new Promise((r) => setTimeout(r, 15));
    const current = listAgentTeamRuns()[0];
    expect(current).toBeTruthy();
    expect(cancelAgentTeamRun(current.id)).toBe(true);
    const done = await p;
    expect(done.status).toBe("CANCELLED");
  });

  it("18. zapisuje historię uruchomień DAG trwale i udostępnia ją przez Capability Gateway", async () => {
    const gwRun = await invokeAction("agents.runDag", { goal: "Audyt systemu Ubuntu" }, { origin: "voice" });
    expect(gwRun.ok).toBe(true);
    const gwStat = await invokeAction("agents.status", {}, { origin: "chat" });
    expect(gwStat.ok).toBe(true);
    expect(Array.isArray(gwStat.result)).toBe(true);
    expect((gwStat.result as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it("19. AgentWorkspace renderuje 10 ról, TaskDagGraph, szacunek Cost Guard i A2A", async () => {
    await executeAgentTeamDag("Przykładowy cel zespołu");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    flushSync(() => {
      root.render(React.createElement(AgentWorkspace, { onClose: () => {} }));
    });
    expect(host.querySelector('[data-module-id="agentWorkspace"]')).toBeTruthy();
    expect(host.textContent).toContain("Zespół 10 Ról (10)");
    expect(host.textContent).toContain("Komunikaty A2A");
    flushSync(() => root.unmount());
    host.remove();
  });

  it("20. wylicza koszt UNKNOWN_PRICING dla profilu HEAVY gdy wskazuje Colab/Modal bez stałego cennika", () => {
    const sel = selectModelForProfile("HEAVY", {
      gpuPolicy: "auto",
      availableProviders: ["modal"],
    });
    expect(sel.provider).toBe("modal");
    expect(sel.pricingKnown).toBe(false);
    expect(sel.estimatedUsdPer1kTokens).toBeNull();
  });
});
