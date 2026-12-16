// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  __resetImpulsStateForTests,
  buildImpulsManifestExport,
  buildImpulsSharePackage,
  calcGrossPln,
  controlImpulsAdbot,
  createImpulsOrder,
  loadImpulsState,
  moveImpulsClientStage,
  rollbackLastImpulsChange,
  runImpulsGuardianPatrol,
  setImpulsOrderPaymentStatus,
  syncImpulsCrmWithJarvis,
  updateImpulsProduct,
  upsertImpulsClient,
  validateAdCompliance,
  validatePolishNip,
} from "../src/lib/impulsManager";
import { runTool, toolDefs } from "../src/lib/tools";
import { grantOutboundScope, riskOf, setConsentHandler } from "../src/lib/permissions";
import { LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { resolveScreen } from "../src/lib/navIntent";
import { selectToolsForIntent } from "../src/lib/toolSelector";
import { store } from "../src/lib/store";

const require = createRequire(import.meta.url);
const { impulsValidateTargetUrl, createImpulsBridge } = require("../electron/impuls-bridge.cjs");

describe("ImPULS Finanse | Akademia — Centrum Zarządzania A–Z", () => {
  beforeEach(() => {
    __resetImpulsStateForTests();
    store.setData((d) => {
      d.leads = [];
      d.tasks = [];
    });
    grantOutboundScope("*");
    setConsentHandler(async () => ({ allow: true, remember: false }));
  });

  afterEach(() => {
    setConsentHandler(null);
    delete (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop;
  });

  it("zawiera dokładnie 14 produktów MASTER v2.1 (Edycja 2027) z poprawnym VAT 23%", () => {
    const s = loadImpulsState();
    expect(s.products).toHaveLength(14);
    const p01 = s.products.find((p) => p.code === "IP/01")!;
    const p17 = s.products.find((p) => p.code === "IP/17")!;
    expect(p01.priceNetPln).toBe(129);
    expect(p01.priceGrossPln).toBe(calcGrossPln(129, 23));
    expect(p01.priceGrossPln).toBe(158.67);
    expect(p17.priceNetPln).toBe(790);
    expect(p17.priceGrossPln).toBe(971.7);

    const upd = updateImpulsProduct("IP/01", { priceNetPln: 149, badge: "Top Start 2027" });
    expect(upd.ok).toBe(true);
    expect(upd.product?.priceGrossPln).toBe(183.27);
    expect(upd.product?.pendingSync).toBe(true);

    const rb = rollbackLastImpulsChange();
    expect(rb.ok).toBe(true);
    expect(loadImpulsState().products.find((p) => p.code === "IP/01")?.priceNetPln).toBe(129);
  });

  it("waliduje polski NIP KSeF i synchronizuje 7-etapowy CRM z bazą leadów JARVIS", () => {
    expect(validatePolishNip("526-025-09-95").valid).toBe(true);
    expect(validatePolishNip("1234567890").valid).toBe(false);

    const c = upsertImpulsClient({
      companyOrName: "Hotel Bałtyk Sp. z o.o.",
      email: "biuro@hotelbaltyk.pl",
      nip: "5260250995",
      interestedCode: "IP/14",
      stage: "qualification",
      note: "Modernizacja kuchni + cyfryzacja POS",
    });
    expect(c.ok).toBe(true);
    expect(c.nipCheck?.valid).toBe(true);
    expect(c.client?.customerMode).toBe("B2B_KSEF");

    const mv = moveImpulsClientStage(c.client!.id, "offer_sent");
    expect(mv.ok).toBe(true);
    expect(mv.client?.stage).toBe("offer_sent");

    const syncRes = syncImpulsCrmWithJarvis();
    expect(syncRes.pushedToJarvis).toBe(1);
    expect(store.data.leads.some((l) => l.company === "Hotel Bałtyk Sp. z o.o." && l.status === "offer")).toBe(true);
  });

  it("obsługuje zamówienia /zamowienie/..., przelewy i KSeF", () => {
    const cr = createImpulsOrder({
      buyerName: "Restauracja Morska",
      buyerEmail: "kontakt@morska.pl",
      nip: "5260250995",
      productCodes: ["IP/14"],
      paymentMethod: "przelew_tradycyjny",
    });
    expect(cr.ok).toBe(true);
    expect(cr.order?.amountGrossPln).toBe(552.27);
    expect(cr.order?.ksefStatus).toBe("do_wystawienia");
    expect(cr.accessUrl).toContain("/zamowienie/");

    const paid = setImpulsOrderPaymentStatus(cr.order!.orderNumber, "paid", "FV/2027/01");
    expect(paid.ok).toBe(true);
    expect(paid.order?.paymentStatus).toBe("paid");
    expect(paid.order?.ksefStatus).toBe("wyslano_ksef");
  });

  it("AdBot 4.0 twardo wymusza politykę PAUSED / LOCAL_ONLY i waliduje treść dotacyjną", () => {
    const blk = controlImpulsAdbot({ action: "set_status", campaignId: "ad-horeca-pro", status: "ACTIVE_LIVE" });
    expect(blk.ok).toBe(false);
    expect(blk.policyLocked).toBe(true);
    expect(blk.message).toContain("PAUSED / LOCAL_ONLY");

    const comp = validateAdCompliance("100% pewność i gwarancja dotacji bez warunków!");
    expect(comp.ok).toBe(false);
    expect(comp.warnings.length).toBeGreaterThan(0);

    const created = controlImpulsAdbot({
      action: "create",
      name: "Test HoReCa",
      targetCode: "IP/14",
      headline: "Kalkulator HoReCa 2027",
      primaryText: "Gotowe formuły XLSX bez makr VBA.",
    });
    expect(created.ok).toBe(true);
    expect(created.campaigns[0].status).toBe("PAUSED");
    expect(created.campaigns[0].policyMode).toBe("LOCAL_ONLY");
  });

  it("generuje link UTM + kod QR oraz uruchamia narzędzia impuls_* w czacie i Live Voice", async () => {
    const share = await buildImpulsSharePackage({
      target: "IP/17",
      utmSource: "jarvis",
      utmMedium: "qr",
      utmCampaign: "test2027",
      channel: "email",
      includeQr: true,
    });
    expect(share.ok).toBe(true);
    expect(share.url).toContain("/materialy/horeca-cyfryzacja-pakiet-laczony");
    expect(share.url).toContain("utm_source=jarvis");
    expect(share.qrDataUrl).toContain("data:image/png;base64,");

    expect(resolveScreen("otwórz panel impuls akademia")?.id).toBe("impuls");

    const tools = [
      "impuls_status", "impuls_catalog_manage", "impuls_crm_manage",
      "impuls_payments_manage", "impuls_adbot_control", "impuls_share_link", "impuls_guardian_run",
    ];
    const names = new Set(toolDefs.map((t) => t.name));
    for (const t of tools) {
      expect(names.has(t)).toBe(true);
      expect(LIVE_VOICE_DESKTOP_TOOLS.has(t)).toBe(true);
      expect(["read", "write"]).toContain(riskOf(t));
    }

    const sel = selectToolsForIntent("sprawdź zamówienia i adbot w impuls akademia", toolDefs).map((d) => d.name);
    expect(sel).toContain("impuls_adbot_control");
    expect(sel).toContain("impuls_payments_manage");

    const catList = await runTool("impuls_catalog_manage", { action: "list" });
    expect(catList).toContain("IP/01");
    expect(catList).toContain("IP/17");

    const adTry = await runTool("impuls_adbot_control", { action: "set_status", campaignId: "ad-horeca-pro", status: "ACTIVE_LIVE" });
    expect(adTry).toContain("PAUSED / LOCAL_ONLY");

    // Patrol z zamockowanym mostkiem Electron
    (window as unknown as { jarvisDesktop?: unknown }).jarvisDesktop = {
      platform: "linux",
      impulsAudit: async () => ({
        ok: true,
        status: "SUCCESS",
        checkedAt: Date.now(),
        origin: "https://impuls-akademia.51.170.224.195.sslip.io",
        health: { httpStatus: 200, latencyMs: 42, status: "ok", db: "connected", dbLatencyMs: 1, storage: "local", stripeOnlineReady: false },
        tls: { ok: true, authorized: true, daysRemaining: 70, validTo: "2027-03-01T00:00:00Z" },
        routesTotal: 20,
        routesOk: 20,
        failedRoutes: [],
      }),
    };
    const rep = await runImpulsGuardianPatrol({ createTasks: true, checkAllProducts: true });
    expect(rep.ok).toBe(true);
    expect(rep.alerts.some((a) => a.includes("stripeOnlineReady=false"))).toBe(true);
    expect(buildImpulsManifestExport()).toContain("PAUSED / LOCAL_ONLY");
  });

  it("impuls-bridge.cjs egzekwuje ochronę SSRF, safeStorage i obsługuje sesję /admin", async () => {
    expect(impulsValidateTargetUrl("https://impuls-akademia.51.170.224.195.sslip.io").ok).toBe(true);
    expect(impulsValidateTargetUrl("http://169.254.169.254/latest/meta-data/").ok).toBe(false);
    expect(impulsValidateTargetUrl("https://evil.example.com").ok).toBe(false);
    expect(impulsValidateTargetUrl("http://127.0.0.1:3000").ok).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-impuls-bridge-"));
    try {
      const bridge = createImpulsBridge({
        storageDir: tmpDir,
        homeDir: tmpDir,
        encrypt: (s: string) => Buffer.from(`ENC:${s}`, "utf8"),
        decrypt: (b: Buffer) => Buffer.from(b).toString("utf8").replace(/^ENC:/, ""),
        request: async (url: string) => {
          if (url.endsWith("/api/admin/auth/login")) {
            return { ok: true, status: 200, latencyMs: 10, headers: { "set-cookie": ["impuls_admin=ok; Path=/; HttpOnly"] }, body: "{}" };
          }
          if (url.endsWith("/api/health")) {
            return { ok: true, status: 200, latencyMs: 15, headers: {}, body: JSON.stringify({ status: "ok", db: "connected", dbLatencyMs: 0, storage: "local", stripeOnlineReady: false }) };
          }
          return { ok: true, status: 200, latencyMs: 12, headers: {}, body: "<html></html>" };
        },
        inspectTls: async () => ({ ok: true, authorized: true, daysRemaining: 72, validTo: "2027-03-01T00:00:00.000Z" }),
      });

      const saved = bridge.saveCreds({ adminEmail: "admin@impuls-finanse.pl", adminPassword: "secret" });
      expect(saved.ok).toBe(true);
      expect(saved.hasAdminPassword).toBe(true);

      const audit = await bridge.liveAudit({ checkAllProducts: true });
      expect(audit.ok).toBe(true);
      expect(audit.routesOk).toBe(20);
      expect(audit.health.db).toBe("connected");

      const apiRes = await bridge.adminRequest({ path: "/api/admin/summary", method: "GET" });
      expect(apiRes.ok).toBe(true);
      expect(bridge.getCredsStatus().sessionAuthenticated).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
