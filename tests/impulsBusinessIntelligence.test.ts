// @vitest-environment jsdom
/**
 * JARVIS 7.0 (Etap P6) — Testy ImPULS Business Intelligence & Marketing Autopilot
 * Obejmuje: 7 ról BI na rzeczywistym ImpulsCenterState, 30-dniowy Autopilot (PENDING_USER_APPROVAL),
 * twarde bramki zgody właściciela (AdBot ACTIVE_LIVE, wysyłka e-mail, mutacja DB), politykę PAUSED / LOCAL_ONLY
 * oraz render zmigrowanego ImpulsCenter w WorkspaceLayout (9 zakładek + brak surowego .sheet).
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { describe, it, expect, beforeEach } from "vitest";
import {
  IMPULS_BI_ROLES,
  generateImpuls30DayAutopilot,
  requestImpulsClientDispatch,
  requestImpulsPaidCampaignLaunch,
  requestImpulsProductionMutation,
  runImpulsBiRole,
} from "../src/lib/impulsIntelligence";
import { createImpulsOrder, loadImpulsState, controlImpulsAdbot } from "../src/lib/impulsManager";
import ImpulsCenter from "../src/components/ImpulsCenter";

describe("ImPULS Business Intelligence — 7 ról BI, Autopilot i Bramki Bezpieczeństwa", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("1. rejestruje dokładnie 7 wyspecjalizowanych ról BI", () => {
    expect(IMPULS_BI_ROLES).toHaveLength(7);
    expect(IMPULS_BI_ROLES.map((r) => r.id)).toEqual([
      "SEO_MANAGER",
      "MARKET_RESEARCHER",
      "CONTENT_CREATOR",
      "SALES_ASSISTANT",
      "CRM_MANAGER",
      "CAMPAIGN_ANALYST",
      "BUSINESS_ANALYST",
    ]);
  });

  it("2. SEO_MANAGER audytuje rzeczywiste ścieżki i liczbę aktywnych ofert z katalogu", () => {
    const st = loadImpulsState();
    const rep = runImpulsBiRole("SEO_MANAGER", st);
    expect(rep.groundedInRealData).toBe(true);
    expect(rep.metrics.find((m) => m.label === "Aktywne URL ofert")?.value).toBe(String(st.products.filter((p) => p.active).length));
  });

  it("3. MARKET_RESEARCHER analizuje realne pasma cen netto między produktem bazowym a VIP", () => {
    const st = loadImpulsState();
    const rep = runImpulsBiRole("MARKET_RESEARCHER", st);
    expect(rep.summary).toContain("produktów Skarbca ZIP");
    expect(rep.metrics.find((m) => m.label === "Segment VIP")?.value).toContain("IP/09");
  });

  it("4. CONTENT_CREATOR generuje szkice treści z prawdziwymi kodami oferty i parametrami UTM", () => {
    const rep = runImpulsBiRole("CONTENT_CREATOR");
    expect(rep.findings.length).toBeGreaterThanOrEqual(1);
    expect(rep.findings[0]).toContain("utm_source=content");
    expect(rep.metrics.find((m) => m.label === "Publikacja")?.value).toBe("Tylko po akceptacji");
  });

  it("5. SALES_ASSISTANT szereguje otwarte leady i wylicza rzeczywistą wartość szans netto", () => {
    const st = loadImpulsState();
    const rep = runImpulsBiRole("SALES_ASSISTANT", st);
    const expectedOpen = st.clients.filter((c) => c.stage !== "archived" && c.stage !== "won_upsell").length;
    expect(rep.metrics.find((m) => m.label === "Otwarte szanse")?.value).toBe(String(expectedOpen));
  });

  it("6. CRM_MANAGER raportuje rozkład 7 etapów lejka i liczbę rekordów CRM", () => {
    const st = loadImpulsState();
    const rep = runImpulsBiRole("CRM_MANAGER", st);
    expect(rep.metrics.find((m) => m.label === "Rekordy CRM")?.value).toBe(String(st.clients.length));
    expect(rep.findings[0]).toContain("Rozkład etapów:");
  });

  it("7. CAMPAIGN_ANALYST potwierdza domyślną politykę AdBot PAUSED / LOCAL_ONLY", () => {
    const rep = runImpulsBiRole("CAMPAIGN_ANALYST");
    expect(rep.summary).toContain("PAUSED / LOCAL_ONLY");
    expect(rep.metrics.find((m) => m.label === "ACTIVE_LIVE")?.value).toBe("0");
  });

  it("8. BUSINESS_ANALYST wylicza przychód brutto i AOV wyłącznie z prawdziwych zamówień (zero zmyślonych liczb)", () => {
    const created = createImpulsOrder({
      buyerName: "Test B2B Sp. z o.o.",
      buyerEmail: "test@impuls.pl",
      productCodes: ["IP/01"],
      paymentMethod: "przelew_tradycyjny",
      paymentStatus: "paid",
    });
    expect(created.ok).toBe(true);
    const st = loadImpulsState();
    const expectedGross = Math.round(
      st.orders.filter((o) => o.paymentStatus === "paid").reduce((a, b) => a + b.amountGrossPln, 0) * 100,
    ) / 100;
    const rep = runImpulsBiRole("BUSINESS_ANALYST", st);
    expect(rep.metrics.find((m) => m.label === "Przychód opłacony brutto")?.value).toBe(`${expectedGross} zł`);
  });

  it("9. Marketing Autopilot 30-Dni zwraca kompletny 4-tygodniowy plan w stanie PENDING_USER_APPROVAL", () => {
    const plan = generateImpuls30DayAutopilot("Skalowanie sprzedaży Edycji 2027");
    expect(plan.status).toBe("PENDING_USER_APPROVAL");
    expect(plan.approvedByUser).toBe(false);
    expect(plan.autoExecutionBlocked).toBe(true);
    expect(plan.adbotPolicy).toBe("PAUSED / LOCAL_ONLY");
    expect(plan.weeks).toHaveLength(4);
    expect(plan.adCreativeDrafts.length).toBeGreaterThanOrEqual(3);
    expect(plan.adCreativeDrafts.every((d) => d.complianceOk)).toBe(true);
    expect(plan.utmLinks.length).toBeGreaterThanOrEqual(1);
    expect(plan.requiresApprovalFor.length).toBeGreaterThanOrEqual(3);
  });

  it("10. requestImpulsPaidCampaignLaunch blokuje start kampanii ACTIVE_LIVE bez zgody właściciela", async () => {
    const stBefore = loadImpulsState();
    const campId = stBefore.campaigns[0]?.id || "none";
    const blocked = await requestImpulsPaidCampaignLaunch(campId, { origin: "voice", approved: false });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("APPROVAL_REQUIRED");
    expect(blocked.adbotPolicy).toBe("PAUSED / LOCAL_ONLY");
    expect(loadImpulsState().campaigns.every((c) => c.status === "PAUSED")).toBe(true);
  });

  it("11. requestImpulsPaidCampaignLaunch aktywuje kampanię tylko po jawnej zgodzie approved: true", async () => {
    const campId = loadImpulsState().campaigns[0].id;
    const okRes = await requestImpulsPaidCampaignLaunch(campId, { origin: "ui", approved: true });
    expect(okRes.ok).toBe(true);
    expect(okRes.status).toBe("EXECUTED");
    controlImpulsAdbot({ action: "lock_paused_policy" });
    expect(loadImpulsState().campaigns.every((c) => c.status === "PAUSED")).toBe(true);
  });

  it("12. requestImpulsClientDispatch twardo blokuje wysyłkę wiadomości do klienta bez zgody", async () => {
    const blocked = await requestImpulsClientDispatch(
      { to: "klient@firma.pl", subject: "Oferta IP/07", body: "Treść" },
      { origin: "chat", approved: false },
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("APPROVAL_REQUIRED");

    const allowed = await requestImpulsClientDispatch(
      { to: "klient@firma.pl", subject: "Oferta IP/07", body: "Treść" },
      { origin: "ui", approved: true },
    );
    expect(allowed.ok).toBe(true);
    expect(allowed.status).toBe("APPROVED_FOR_MAILER");
  });

  it("13. requestImpulsProductionMutation blokuje modyfikację bazy produkcyjnej bez zgody właściciela", async () => {
    const blocked = await requestImpulsProductionMutation(
      { operation: "UPDATE_PRICE", target: "Oracle SQLite" },
      { origin: "voice", approved: false },
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("APPROVAL_REQUIRED");

    const allowed = await requestImpulsProductionMutation(
      { operation: "UPDATE_PRICE", target: "Oracle SQLite" },
      { origin: "ui", approved: true },
    );
    expect(allowed.ok).toBe(true);
    expect(allowed.status).toBe("AUTHORIZED_FOR_SYNC");
  });

  it("14. ImpulsCenter renderuje się w WorkspaceLayout (brak surowego .sheet) i zawiera 9 zakładek wraz z BI", () => {
    Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    flushSync(() => {
      root.render(createElement(ImpulsCenter, { onClose: () => {} }));
    });
    expect(host.querySelector(".panel.panel-xl.ows-hosted")).toBeTruthy();
    expect(host.querySelector('[data-module-id="impuls"]')).toBeTruthy();
    expect(host.textContent).toContain("ImPULS Finanse | Akademia");
    expect(host.textContent).toContain("BI & Autopilot 30-Dni");

    const biBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /BI & Autopilot 30-Dni/i.test(b.textContent || ""),
    );
    expect(biBtn).toBeTruthy();
    flushSync(() => biBtn?.click());
    expect(host.textContent).toContain("7 Ról Business Intelligence ImPULS");
    expect(host.textContent).toContain("PENDING_USER_APPROVAL");

    const planBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /Przygotuj Plan 30-Dni/i.test(b.textContent || ""),
    );
    expect(planBtn).toBeTruthy();
    flushSync(() => planBtn?.click());
    expect(host.textContent).toContain("Tydzień 1");
    expect(host.textContent).toContain("Tydzień 4");

    flushSync(() => root.unmount());
    host.remove();
  });

  it("15. Narzędzie impuls_bi_report jest zarejestrowane z uprawnieniem read i obsługuje tryb role/autopilot", async () => {
    const { toolDefs, runTool } = await import("../src/lib/tools");
    const { riskOf } = await import("../src/lib/permissions");
    expect(toolDefs.some((t) => t.name === "impuls_bi_report")).toBe(true);
    expect(riskOf("impuls_bi_report")).toBe("read");
    const out = await runTool("impuls_bi_report", { action: "autopilot", goal: "Test 30D" });
    expect(out).toContain("PENDING_USER_APPROVAL");
  });

  it("16. Wszystkie 7 ról BI działają poprawnie nawet przy pustych listach zamówień i klientów (brak NaN/Infinity)", () => {
    const base = loadImpulsState();
    const emptyState = { ...base, clients: [], orders: [] };
    IMPULS_BI_ROLES.forEach((role) => {
      const rep = runImpulsBiRole(role.id, emptyState);
      expect(rep.summary.indexOf("NaN")).toBe(-1);
      expect(rep.summary.indexOf("Infinity")).toBe(-1);
      rep.metrics.forEach((m) => {
        expect(m.value.indexOf("NaN")).toBe(-1);
      });
    });
  });
});
