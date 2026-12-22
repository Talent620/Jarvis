import { describe, expect, it } from "vitest";
import {
  ARCHITECT_SWE_PLAYBOOK,
  DEVELOPER_SWE_PLAYBOOK,
  getSwePlaybookForRole,
} from "../forge/coding-knowledge.mjs";

describe("Inżynierska baza wiedzy offline (0 tokenów)", () => {
  it("udostępnia niepuste reguły SWE dla roli architect i developer", () => {
    expect(typeof ARCHITECT_SWE_PLAYBOOK).toBe("string");
    expect(ARCHITECT_SWE_PLAYBOOK.length).toBeGreaterThan(20);
    expect(typeof DEVELOPER_SWE_PLAYBOOK).toBe("string");
    expect(DEVELOPER_SWE_PLAYBOOK.length).toBeGreaterThan(20);

    const archBlock = getSwePlaybookForRole("architect");
    const devBlock = getSwePlaybookForRole("developer");
    const dbgBlock = getSwePlaybookForRole("debugger", { isPivotOrDebug: true });
    expect(archBlock.length).toBeGreaterThan(20);
    expect(devBlock.length).toBeGreaterThan(20);
    expect(dbgBlock.length).toBeGreaterThan(20);
  });
});
