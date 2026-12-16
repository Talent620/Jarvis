import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onScreenRequest } from "../src/lib/navIntent";
import {
  clearGatewayAuditForTests,
  getAction,
  getGatewayAudit,
  invokeAction,
  listActions,
  mapLegacyRisk,
  registerAction,
  resetGatewayForTests,
  searchActions,
} from "../src/lib/capabilityGateway";
import { listRecents, resetWorkspaceStateForTests } from "../src/lib/workspaceState";

describe("JARVIS 7.0 — Unified Capability Gateway (P1)", () => {
  beforeEach(() => {
    resetWorkspaceStateForTests();
    resetGatewayForTests();
    clearGatewayAuditForTests();
  });

  afterEach(() => {
    clearGatewayAuditForTests();
    resetGatewayForTests();
  });

  it("1. mapLegacyRisk mapuje poziomy read/write/outbound na 6-stopniową skalę RiskGuard", () => {
    expect(mapLegacyRisk("read")).toBe("READ");
    expect(mapLegacyRisk("write")).toBe("LOCAL_REVERSIBLE");
    expect(mapLegacyRisk("outbound")).toBe("EXTERNAL");
  });

  it("2. wbudowane akcje nav.open:<screen> oraz live.toggle są automatycznie zarejestrowane", () => {
    expect(getAction("nav.open:web")).toBeDefined();
    expect(getAction("nav.open:forge")).toBeDefined();
    expect(getAction("live.toggle")).toBeDefined();
    expect(listActions().length).toBeGreaterThan(30);
  });

  it("3. registerAction rejestruje niestandardową akcję, a searchActions wyszukuje po słowach kluczowych", () => {
    registerAction({
      id: "demo.ping",
      label: "Sprawdź status węzła",
      keywords: ["diagnostyka", "ping", "node"],
      risk: "READ",
      run: () => "pong",
    });

    const hits = searchActions("diagnostyka");
    expect(hits.some((a) => a.id === "demo.ping")).toBe(true);
  });

  it("4. akcja READ wykonuje się z dowolnego origin i zapisuje ślad w audycie", async () => {
    const runSpy = vi.fn(() => ({ ok: 1 }));
    registerAction({
      id: "test.read",
      label: "Odczyt danych",
      keywords: [],
      risk: "READ",
      run: runSpy,
    });

    const res = await invokeAction("test.read", { q: "abc" }, { origin: "voice" });
    expect(res.ok).toBe(true);
    expect(res.status).toBe("EXECUTED");
    expect(res.result).toEqual({ ok: 1 });
    expect(runSpy).toHaveBeenCalledTimes(1);

    const audit = getGatewayAudit();
    expect(audit[0]).toMatchObject({
      actionId: "test.read",
      origin: "voice",
      risk: "READ",
      status: "EXECUTED",
    });
  });

  it("5. akcja FINANCIAL bez zgody jest twardo blokowana (APPROVAL_REQUIRED) i nie uruchamia run", async () => {
    const runSpy = vi.fn();
    registerAction({
      id: "pay.charge",
      label: "Opłać kampanię",
      keywords: [],
      risk: "FINANCIAL",
      run: runSpy,
    });

    const res = await invokeAction("pay.charge", { amount: 500 }, { origin: "chat" });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("APPROVAL_REQUIRED");
    expect(runSpy).not.toHaveBeenCalled();
    expect(getGatewayAudit()[0].status).toBe("APPROVAL_REQUIRED");
  });

  it("6. akcja DESTRUCTIVE przy odrzuceniu przez callback approve zostaje zablokowana", async () => {
    const runSpy = vi.fn();
    registerAction({
      id: "db.wipe",
      label: "Wyczyść bazę",
      keywords: [],
      risk: "DESTRUCTIVE",
      run: runSpy,
    });

    const approve = vi.fn(async () => false);
    const res = await invokeAction("db.wipe", {}, { origin: "ui", approve });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(false);
    expect(res.status).toBe("APPROVAL_REQUIRED");
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("7. akcja DESTRUCTIVE po pozytywnej zgodzie callbacku approve zostaje wykonana", async () => {
    const runSpy = vi.fn(() => "wykonano");
    registerAction({
      id: "file.purge",
      label: "Usuń stare logi",
      keywords: [],
      risk: "DESTRUCTIVE",
      run: runSpy,
    });

    const approve = vi.fn(async () => true);
    const res = await invokeAction("file.purge", { days: 30 }, { origin: "palette", approve });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(true);
    expect(res.status).toBe("EXECUTED");
    expect(res.result).toBe("wykonano");
    expect(getGatewayAudit()[0].origin).toBe("palette");
  });

  it("8. flaga requiresApproval=true wymusza zgodę nawet dla ryzyka SYSTEM/LOCAL_REVERSIBLE", async () => {
    const runSpy = vi.fn();
    registerAction({
      id: "sys.restart",
      label: "Restart usługi",
      keywords: [],
      risk: "SYSTEM",
      requiresApproval: true,
      run: runSpy,
    });

    const blocked = await invokeAction("sys.restart", {}, { origin: "chat" });
    expect(blocked.status).toBe("APPROVAL_REQUIRED");
    expect(runSpy).not.toHaveBeenCalled();

    const allowed = await invokeAction("sys.restart", {}, { origin: "ui", approved: true });
    expect(allowed.status).toBe("EXECUTED");
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("9. nieznana akcja zwraca NOT_FOUND i loguje wpis w audycie", async () => {
    const res = await invokeAction("nonexistent.action", {}, { origin: "chat" });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("NOT_FOUND");
    expect(getGatewayAudit()[0].status).toBe("NOT_FOUND");
  });

  it("10. błąd wewnątrz run() zwraca status ERROR i nie przerywa pracy gateway", async () => {
    registerAction({
      id: "test.boom",
      label: "Test błędu",
      keywords: [],
      risk: "READ",
      run: () => {
        throw new Error("Awaria adaptera");
      },
    });

    const res = await invokeAction("test.boom", {}, { origin: "ui" });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("ERROR");
    expect(res.message).toContain("Awaria adaptera");
    expect(getGatewayAudit()[0].status).toBe("ERROR");
  });

  it("11. nav.open:finance wywołuje requestScreen('finance') oraz recordVisit('finance')", async () => {
    const seen: string[] = [];
    const off = onScreenRequest((id) => seen.push(id));
    try {
      const res = await invokeAction("nav.open:finance", { screen: "finance" }, { origin: "chat" });
      expect(res.ok).toBe(true);
      expect(seen).toEqual(["finance"]);
      expect(listRecents()).toContain("finance");
    } finally {
      off();
    }
  });

  it("12. audyt przechowuje origin dla każdej z 4 ścieżek wywołania (ui/palette/chat/voice)", async () => {
    const origins = ["ui", "palette", "chat", "voice"] as const;
    for (const o of origins) {
      await invokeAction("nav.open:web", {}, { origin: o });
    }
    const loggedOrigins = getGatewayAudit().slice(0, 4).map((e) => e.origin);
    expect(loggedOrigins.reverse()).toEqual(["ui", "palette", "chat", "voice"]);
  });
});
