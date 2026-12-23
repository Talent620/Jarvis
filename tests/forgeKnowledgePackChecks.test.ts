import { describe, expect, it } from "vitest";
import {
  ARCHITECT_SWE_PLAYBOOK,
  DEVELOPER_SWE_PLAYBOOK,
  SYSTEM_DIAGNOSTICS_PLAYBOOK,
  JARVIS_SHORTCUTS_PLAYBOOK,
  ES2019_COMPATIBILITY_PLAYBOOK,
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

  it("zawiera polskie wpisy o diagnostyce dysku, RAM i procesów", () => {
    expect(typeof SYSTEM_DIAGNOSTICS_PLAYBOOK).toBe("string");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("df -h");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("free -m");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("top");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("zram-config");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("8 GB RAM");
  });

  it("zawiera podział na domeny wiedzy (architekt, developer, debugger, reviewer, cli)", () => {
    // Sprawdź, że każda domena ma swój unikalny playbook
    expect(ARCHITECT_SWE_PLAYBOOK).toContain("Playbook SWE-bench (Architektura)");
    expect(DEVELOPER_SWE_PLAYBOOK).toContain("Playbook SWE-bench (Inżynieria Kodu)");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("Szybka diagnostyka systemowa");

    // Sprawdź, że getSwePlaybookForRole zwraca odpowiednie bloki dla każdej domeny
    const architectBlock = getSwePlaybookForRole("architect");
    const developerBlock = getSwePlaybookForRole("developer");
    const debuggerBlock = getSwePlaybookForRole("debugger");
    const reviewerBlock = getSwePlaybookForRole("reviewer");
    const cliBlock = getSwePlaybookForRole("cli");

    expect(architectBlock).toContain("Playbook SWE-bench (Architektura)");
    expect(developerBlock).toContain("Playbook SWE-bench (Inżynieria Kodu)");
    expect(debuggerBlock).toContain("Reguła Anty-Pętli SWE (Debugger)");
    expect(reviewerBlock).toContain("Playbook SWE-Review (Bramka Krytyka)");
    expect(cliBlock).toContain("[PLAYBOOK AUTONOMICZNEJ INŻYNIERII SWE 2026]");

    // Sprawdź, że bloki są różne (nie są to duplikaty)
    expect(architectBlock).not.toEqual(developerBlock);
    expect(developerBlock).not.toEqual(debuggerBlock);
    expect(debuggerBlock).not.toEqual(reviewerBlock);
    expect(reviewerBlock).not.toEqual(cliBlock);
  });

  it("zawiera spójny opis skrótów klawiszowych JARVIS (Ctrl+Shift+F, Ctrl+Shift+D, Ctrl+Shift+R)", () => {
    expect(typeof JARVIS_SHORTCUTS_PLAYBOOK).toBe("string");
    expect(JARVIS_SHORTCUTS_PLAYBOOK).toContain("Ctrl+Shift+F");
    expect(JARVIS_SHORTCUTS_PLAYBOOK).toContain("Ctrl+Shift+D");
    expect(JARVIS_SHORTCUTS_PLAYBOOK).toContain("Ctrl+Shift+R");
  });

  it("zawiera konkretne przykłady bezpiecznych zamienników dla ES2019 (lookbehind, replaceAll, at)", () => {
    expect(typeof ES2019_COMPATIBILITY_PLAYBOOK).toBe("string");
    expect(ES2019_COMPATIBILITY_PLAYBOOK).toContain("lookbehind");
    expect(ES2019_COMPATIBILITY_PLAYBOOK).toContain(".replaceAll()");
    expect(ES2019_COMPATIBILITY_PLAYBOOK).toContain(".at()");
    expect(ES2019_COMPATIBILITY_PLAYBOOK).toContain("grupy przechwytującej");
    expect(ES2019_COMPATIBILITY_PLAYBOOK).toContain("flagą globalną");
  });

  it("zawiera wskazówki optymalizacji dla systemów na USB i 8 GB RAM (zram-config, noatime, Baloo)", () => {
    expect(typeof SYSTEM_DIAGNOSTICS_PLAYBOOK).toBe("string");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("zram-config");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("noatime");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("Baloo");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("8 GB RAM");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("USB");
  });

  it("zawiera spójne wskazówki dla profilu USB + 8 GB RAM (swap kompresja, wyłączone indeksowanie, noatime)", () => {
    expect(typeof SYSTEM_DIAGNOSTICS_PLAYBOOK).toBe("string");
    // Sprawdź kluczowe elementy profilu USB + 8GB RAM
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("zram-config");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("noatime");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("Baloo");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("8 GB RAM");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("USB");
    // Sprawdź spójność: kompresja swap w RAM + wyłączone indeksowanie + noatime
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("kompresji pamięci swap w RAM");
    expect(SYSTEM_DIAGNOSTICS_PLAYBOOK).toContain("wyłącz timeline i indeksowanie");
  });
});
