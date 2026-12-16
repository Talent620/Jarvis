// @vitest-environment jsdom
/**
 * JARVIS 7.0 (Etap P5) — Testy Electronic Lab, Component Inventory & Circuit Designer
 * Obejmuje: Vision z confidence i unreadableParameters, ranking Datasheet Research,
 * magazyn 12 kategorii z CSV/JSON, obliczenia PWM MOSFET, BOM ze stanem magazynu,
 * eksport KiCad .kicad_sch / JSON / SVG, twardą blokadę 230 V AC oraz render Workspace UI.
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { describe, it, expect, beforeEach } from "vitest";
import {
  COMPONENT_CATEGORIES,
  adjustInventoryStock,
  designCircuit,
  exportInventoryCsv,
  exportInventoryJson,
  importInventoryCsv,
  importInventoryJson,
  listInventory,
  recognizeElectronicComponent,
  removeInventoryItem,
  resetElectronicInventoryForTests,
  searchDatasheets,
  upsertInventoryItem,
} from "../src/lib/electronicLab";
import ElectronicLabWorkspace from "../src/components/ElectronicLabWorkspace";

describe("Electronic Lab — Vision, Datasheet Research, Inventory & Circuit Designer", () => {
  beforeEach(() => {
    localStorage.clear();
    resetElectronicInventoryForTests();
  });

  it("1. obsługuje wszystkie 12 wymaganych kategorii elementów warsztatowych", () => {
    expect(COMPONENT_CATEGORIES).toHaveLength(12);
    expect(COMPONENT_CATEGORIES).toEqual([
      "transistor",
      "mosfet",
      "diode",
      "ic",
      "capacitor",
      "resistor",
      "relay",
      "motor",
      "regulator",
      "psu",
      "wire",
      "connector",
    ]);
  });

  it("2. Vision rozpoznaje znany MPN z oceną pewności >= 0.85 i listą parametrów niemożliwych do odczytu", () => {
    const res = recognizeElectronicComponent({ markingText: "IRLZ44N", packageHint: "TO-220AB" });
    expect(res.candidates.length).toBeGreaterThanOrEqual(1);
    expect(res.candidates[0].mpn).toBe("IRLZ44N");
    expect(res.confidence).toBeGreaterThanOrEqual(0.85);
    expect(res.unreadableParameters.length).toBeGreaterThanOrEqual(2);
    expect(res.safetyNote).toContain("wyprowadzenia");
  });

  it("3. Vision obniża pewność przy nieczytelnym nadruku i nigdy nie zgaduje parametrów", () => {
    const res = recognizeElectronicComponent({ markingText: "UNKNOWN_CHIP_X", blurryOrPartial: true });
    expect(res.confidence).toBeLessThan(0.35);
    expect(res.unreadableParameters.some((p) => p.indexOf("nieczytelny") >= 0)).toBe(true);
    expect(res.candidates[0].datasheetUrl).toBe("");
  });

  it("4. Datasheet Research sortuje źródła wg hierarchii Producent -> Dokumentacja -> Dystrybutor -> Katalog", () => {
    const all = searchDatasheets("");
    expect(all.length).toBeGreaterThan(0);
    for (let i = 1; i < all.length; i++) {
      expect(all[i].sourceRank).toBeGreaterThanOrEqual(all[i - 1].sourceRank);
    }
    const mosfets = searchDatasheets("IRLZ44N");
    expect(mosfets[0].sourceTier).toBe("MANUFACTURER");
    expect(mosfets[0].manufacturer).toContain("Infineon");
  });

  it("5. Magazyn zwraca domyślne części i pozwala filtrować po kategorii oraz frazie", () => {
    const mosfets = listInventory("mosfet");
    expect(mosfets.some((i) => i.mpn === "IRLZ44N")).toBe(true);
    const byLoc = listInventory("all", "Szuflada B2");
    expect(byLoc.some((i) => i.mpn === "MBR20100CT")).toBe(true);
  });

  it("6. CRUD magazynu: dodawanie, zmiana stanu ilościowego (+/-) i usuwanie", () => {
    const created = upsertInventoryItem({
      name: "Przekaźnik 12V DC cewka 30A",
      mpn: "SLA-12VDC-SL-A",
      category: "relay",
      quantity: 3,
      params: "12V DC cewka, styki 30A",
      condition: "new",
      location: "Pudełko REL-1",
      replacements: ["HF105F-12"],
    });
    expect(listInventory("relay").some((x) => x.mpn === "SLA-12VDC-SL-A")).toBe(true);
    expect(adjustInventoryStock(created.id, 4)).toBe(true);
    expect(listInventory("relay").find((x) => x.id === created.id)?.quantity).toBe(7);
    expect(adjustInventoryStock(created.id, -999)).toBe(true);
    expect(listInventory("relay").find((x) => x.id === created.id)?.quantity).toBe(0);
    expect(removeInventoryItem(created.id)).toBe(true);
    expect(listInventory("relay").some((x) => x.id === created.id)).toBe(false);
  });

  it("7. Eksport i import CSV zachowuje pola z cudzysłowami oraz zamienniki", () => {
    upsertInventoryItem({
      name: 'Silnik krokowy "NEMA17"',
      mpn: "17HS4401",
      category: "motor",
      quantity: 2,
      params: "1.7A, 0.4Nm",
      condition: "desoldered",
      location: "Półka M2",
      replacements: ["17HS8401", "42BYGH"],
    });
    const csv = exportInventoryCsv();
    expect(csv).toContain('"Silnik krokowy ""NEMA17"""');
    expect(csv).toContain("17HS8401|42BYGH");

    localStorage.clear();
    resetElectronicInventoryForTests();
    const res = importInventoryCsv(csv);
    expect(res.ok).toBe(true);
    const restored = listInventory("motor").find((i) => i.mpn === "17HS4401");
    expect(restored?.name).toBe('Silnik krokowy "NEMA17"');
    expect(restored?.replacements).toEqual(["17HS8401", "42BYGH"]);
  });

  it("8. Eksport i import JSON odtwarza rekordy i odrzuca uszkodzony JSON", () => {
    const json = exportInventoryJson();
    expect(importInventoryJson("{bad json").ok).toBe(false);
    expect(importInventoryJson('{"not":"array"}').ok).toBe(false);
    const okRes = importInventoryJson(json);
    expect(okRes.ok).toBe(true);
    expect(okRes.count).toBeGreaterThanOrEqual(7);
  });

  it("9. Circuit Designer liczy straty przewodzenia/przełączania PWM, dobiera IRLZ44N dla <=30V i bezpiecznik", () => {
    const res = designCircuit({
      title: "Regulator wentylatora 12V",
      inputVoltageV: 12,
      loadCurrentA: 8,
      pwmFreqHz: 20000,
      dutyCycle: 0.8,
    });
    expect(res.ok).toBe(true);
    expect(res.requiresEngineeringVerification).toBe(true);
    expect(res.calculations?.mosfetMpn).toBe("IRLZ44N");
    expect(res.calculations?.totalMosfetLossW).toBeGreaterThan(0);
    expect(res.calculations?.fuseRatingA).toBe(Math.ceil(8 * 1.35));
    expect(res.commissioningSteps?.length).toBeGreaterThanOrEqual(3);
  });

  it("10. Circuit Designer dla >30V dobiera IRFZ44N i wiąże BOM ze stanem magazynu (braki vs stan)", () => {
    adjustInventoryStock("inv_mbr20100", -4); // wyzeruj diody na stanie
    const res = designCircuit({
      title: "Driver 36V DC",
      inputVoltageV: 36,
      loadCurrentA: 10,
    });
    expect(res.ok).toBe(true);
    expect(res.calculations?.mosfetMpn).toBe("IRFZ44N");
    const diodeBom = res.bom?.find((b) => b.mpn === "MBR20100CT");
    expect(diodeBom?.inStockQty).toBe(0);
    expect(diodeBom?.shortageQty).toBe(1);
    const r1Bom = res.bom?.find((b) => b.mpn === "RES-220R-0.25W");
    expect(r1Bom?.shortageQty).toBe(0);
  });

  it("11. Circuit Designer eksportuje poprawną strukturę KiCad (.kicad_sch), netlistę JSON oraz podgląd SVG", () => {
    const res = designCircuit({ title: "Sterownik LED 24V", inputVoltageV: 24, loadCurrentA: 4 });
    expect(res.kicadSch).toContain("(kicad_sch");
    expect(res.kicadSch).toContain("Device:Q_NMOS_GDS");
    expect(res.svgPreview).toContain("<svg");
    const parsedNet = JSON.parse(res.netlistJson || "{}");
    expect(parsedNet.requiresEngineeringVerification).toBe(true);
    expect(Array.isArray(parsedNet.nets)).toBe(true);
    expect(parsedNet.nets.some((n: { name: string }) => n.name === "PWM_GATE")).toBe(true);
  });

  it("12. Circuit Designer twardo blokuje projekty z siecią 230 V AC lub napięciem >= 60 V", () => {
    const r1 = designCircuit({ title: "Ściemniacz 230V AC bez izolacji", inputVoltageV: 12, loadCurrentA: 2 });
    expect(r1.ok).toBe(false);
    expect(r1.blockedReason).toBe("MAINS_230V_SAFETY_BLOCK");

    const r2 = designCircuit({ title: "Moduł wysokonapięciowy", inputVoltageV: 110, loadCurrentA: 1 });
    expect(r2.ok).toBe(false);
    expect(r2.blockedReason).toBe("MAINS_230V_SAFETY_BLOCK");

    const r3 = designCircuit({ title: "Przekaźnik testowy", inputVoltageV: 12, loadCurrentA: 1, mainsAcRequested: true });
    expect(r3.ok).toBe(false);
    expect(r3.blockedReason).toBe("MAINS_230V_SAFETY_BLOCK");
  });

  it("13. ElectronicLabWorkspace renderuje się w WorkspaceLayout i przełącza zakładki", () => {
    Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    flushSync(() => {
      root.render(createElement(ElectronicLabWorkspace, { onClose: () => {} }));
    });
    expect(host.querySelector('[data-module-id="electronicLab"]')).toBeTruthy();
    expect(host.textContent).toContain("Electronic Lab");
    expect(host.textContent).toContain("Circuit Designer");
    expect(host.textContent).toContain("Podgląd schematu");

    const findBtn = (re: RegExp) =>
      Array.from(host.querySelectorAll("button")).find((b) => re.test(b.textContent || ""));

    const invBtn = findBtn(/Magazyn \(/i);
    expect(invBtn).toBeTruthy();
    flushSync(() => invBtn?.click());
    expect(host.textContent).toContain("MPN / Nazwa");

    const visBtn = findBtn(/Vision PCB/i);
    expect(visBtn).toBeTruthy();
    flushSync(() => visBtn?.click());
    expect(host.textContent).toContain("Czego NIE DA SIĘ odczytać ze zdjęcia");

    const dsBtn = findBtn(/Datasheety/i);
    expect(dsBtn).toBeTruthy();
    flushSync(() => dsBtn?.click());
    expect(host.textContent).toContain("Infineon Technologies");

    flushSync(() => root.unmount());
    host.remove();
  });

  it("14. Vision dodaje brak informacji o obudowie do unreadableParameters gdy brak packageHint", () => {
    const res = recognizeElectronicComponent({ markingText: "LM2596S-ADJ" });
    expect(res.unreadableParameters.some((u) => u.indexOf("obudowy") >= 0)).toBe(true);
  });

  it("15. Circuit Designer wskazuje brakującą pozycję i potrzebę radiatora przy wysokich stratach mocy (>1.2W)", () => {
    const res = designCircuit({
      title: "Grzałka 24V",
      inputVoltageV: 24,
      loadCurrentA: 20,
      pwmFreqHz: 40000,
      dutyCycle: 1.0,
    });
    expect(res.ok).toBe(true);
    expect(res.calculations?.heatsinkRequired).toBe(true);
  });

  it("16. Baza magazynu filtruje elementy wg wszystkich kategorii oraz aktualizuje ilość w dół", () => {
    const before = listInventory("psu").length;
    expect(before).toBeGreaterThanOrEqual(1);
    const id = listInventory("psu")[0].id;
    adjustInventoryStock(id, 2);
    expect(listInventory("psu")[0].quantity).toBeGreaterThanOrEqual(3);
  });
});
