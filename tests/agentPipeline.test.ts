import { describe, expect, it } from "vitest";
import { runAgentPipeline, roleForStep } from "../src/lib/agentPipeline";
import { confirmed, failed } from "../src/lib/actionOutcome";

describe("agent pipeline", () => {
  it("przypisuje specjalistów na podstawie celu kroku", () => {
    expect(roleForStep({ id: "1", intent: "napisz moduł" })).toBe("coder");
    expect(roleForStep({ id: "2", intent: "uruchom testy" })).toBe("tester");
    expect(roleForStep({ id: "3", intent: "napraw błąd" })).toBe("debugger");
    expect(roleForStep({ id: "4", intent: "oceń diff" })).toBe("reviewer");
  });

  it("kończy zatwierdzeniem tylko po potwierdzeniu wszystkich kroków", async () => {
    const result = await runAgentPipeline(
      { goal: "zmiana", steps: [{ id: "code", intent: "napisz kod", tool: "write" }, { id: "test", intent: "uruchom testy", tool: "test", dependsOn: ["code"] }] },
      { toolExists: () => true, riskOf: () => "read", execTool: async () => ({ outcome: confirmed() }), now: () => 1 },
    );
    expect(result.approved).toBe(true);
    expect(result.events.map((event) => event.role)).toEqual(["planner", "coder", "tester", "reviewer"]);
  });

  it("reviewer odrzuca przebieg z błędem", async () => {
    const result = await runAgentPipeline(
      { goal: "zmiana", steps: [{ id: "code", intent: "napisz kod", tool: "write" }] },
      { toolExists: () => true, riskOf: () => "write", execTool: async () => ({ outcome: failed("boom") }), now: () => 1 },
    );
    expect(result.approved).toBe(false);
    expect(result.events.at(-1)?.state).toBe("failed");
  });

  // Charakterystyka M8 (ADR-0023): zachowanie bazowe przed rozbudową verify/fix/review
  it("M8 charakterystyka: błąd w pierwszym kroku zatrzymuje zależny krok bez aprobaty", async () => {
    const result = await runAgentPipeline(
      {
        goal: "zmiana zależna",
        steps: [
          { id: "code", intent: "napisz moduł", tool: "write" },
          { id: "verify", intent: "uruchom testy", tool: "test", dependsOn: ["code"] },
        ],
      },
      { toolExists: () => true, riskOf: () => "write", execTool: async () => ({ outcome: failed("err") }), now: () => 10 },
    );
    expect(result.approved).toBe(false);
    expect(result.events.some((e) => e.role === "planner")).toBe(true);
  });

  it("M8 charakterystyka: rola debugger dla kroków naprawczych i brak utraty zdarzeń", async () => {
    expect(roleForStep({ id: "fix", intent: "napraw błąd modułu" })).toBe("debugger");
    const result = await runAgentPipeline(
      { goal: "poprawka", steps: [{ id: "fix", intent: "napraw błąd", tool: "write" }] },
      { toolExists: () => true, riskOf: () => "read", execTool: async () => ({ outcome: confirmed() }), now: () => 20 },
    );
    expect(result.approved).toBe(true);
    expect(result.events.length).toBeGreaterThanOrEqual(3);
  });
});
