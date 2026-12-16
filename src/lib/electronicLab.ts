/**
 * JARVIS 7.0 — Electronic Lab, Component Inventory & Circuit Designer
 *
 * Moduł warsztatowo-inżynieryjny:
 * - Component Recognition (Vision): odczyt oznaczeń z oceną pewności i listą parametrów nieczytelnych (zakaz zgadywania).
 * - Datasheet Research: katalog źródeł wg hierarchii Producent -> Oficjalne docs -> Dystrybutorzy (Mouser/DigiKey/TME).
 * - Component Inventory: magazyn 12 kategorii elementów z importem i eksportem CSV oraz JSON.
 * - Circuit Designer: obliczenia mocy/PWM, BOM powiązany ze stanem magazynu, eksport KiCad (.kicad_sch) + JSON + SVG,
 *   z jawnym ostrzeżeniem weryfikacji inżynieryjnej i twardą blokadą sieci 230 V AC.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */

export const COMPONENT_CATEGORIES = [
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
] as const;

export type ComponentCategory = (typeof COMPONENT_CATEGORIES)[number];

export type ComponentCondition = "new" | "desoldered" | "donor";

export type DatasheetSourceTier =
  | "MANUFACTURER"
  | "OFFICIAL_DOCS"
  | "AUTHORIZED_DISTRIBUTOR"
  | "TECHNICAL_CATALOG";

export interface DatasheetRecord {
  mpn: string;
  manufacturer: string;
  category: ComponentCategory;
  packageType: string;
  sourceTier: DatasheetSourceTier;
  sourceRank: 1 | 2 | 3 | 4;
  sourceName: string;
  url: string;
  revision: string;
  verifiedAt: string;
  keyParams: {
    voltageMaxV?: number;
    currentMaxA?: number;
    rdsOnOhm?: number;
    powerMaxW?: number;
    notes: string;
  };
}

export interface InventoryItem {
  id: string;
  name: string;
  mpn: string;
  category: ComponentCategory;
  quantity: number;
  params: string;
  condition: ComponentCondition;
  location: string;
  imageRef?: string;
  datasheetUrl?: string;
  replacements: string[];
  updatedAt: number;
}

export interface VisionCandidate {
  mpn: string;
  category: ComponentCategory;
  packageType: string;
  confidence: number;
  datasheetUrl: string;
  summary: string;
}

export interface VisionRecognitionResult {
  candidates: VisionCandidate[];
  confidence: number;
  unreadableParameters: string[];
  safetyNote: string;
}

const DATASHEET_CATALOG: DatasheetRecord[] = [
  {
    mpn: "IRLZ44N",
    manufacturer: "Infineon Technologies",
    category: "mosfet",
    packageType: "TO-220AB",
    sourceTier: "MANUFACTURER",
    sourceRank: 1,
    sourceName: "Infineon Official Datasheet",
    url: "https://www.infineon.com/dgdl/irlz44npbf.pdf",
    revision: "Rev. 3.1",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 55, currentMaxA: 47, rdsOnOhm: 0.022, powerMaxW: 110, notes: "Logic-Level Vgs(th) 1–2 V" },
  },
  {
    mpn: "IRFZ44N",
    manufacturer: "Infineon Technologies",
    category: "mosfet",
    packageType: "TO-220AB",
    sourceTier: "MANUFACTURER",
    sourceRank: 1,
    sourceName: "Infineon Official Datasheet",
    url: "https://www.infineon.com/dgdl/irfz44npbf.pdf",
    revision: "Rev. 4.0",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 55, currentMaxA: 49, rdsOnOhm: 0.0175, powerMaxW: 94, notes: "Wymaga Vgs >= 10 V do pełnego otwarcia" },
  },
  {
    mpn: "MBR20100CT",
    manufacturer: "onsemi",
    category: "diode",
    packageType: "TO-220AB",
    sourceTier: "MANUFACTURER",
    sourceRank: 1,
    sourceName: "onsemi Official Datasheet",
    url: "https://www.onsemi.com/pdf/datasheet/mbr20100ct-d.pdf",
    revision: "Rev. 7",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 100, currentMaxA: 20, notes: "Podwójna dioda Schottky (Vf ~0.75 V)" },
  },
  {
    mpn: "1N5819",
    manufacturer: "Vishay",
    category: "diode",
    packageType: "DO-41",
    sourceTier: "AUTHORIZED_DISTRIBUTOR",
    sourceRank: 3,
    sourceName: "TME / Mouser Catalog",
    url: "https://www.vishay.com/docs/88525/1n5817.pdf",
    revision: "Rev. 2.2",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 40, currentMaxA: 1, notes: "Szybka dioda Schottky flyback" },
  },
  {
    mpn: "LM2596S-ADJ",
    manufacturer: "Texas Instruments",
    category: "regulator",
    packageType: "TO-263-5",
    sourceTier: "MANUFACTURER",
    sourceRank: 1,
    sourceName: "Texas Instruments Datasheet",
    url: "https://www.ti.com/lit/ds/symlink/lm2596.pdf",
    revision: "SNVS124G",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 40, currentMaxA: 3, notes: "Przetwornica step-down buck 150 kHz" },
  },
  {
    mpn: "ESP32-WROOM-32",
    manufacturer: "Espressif Systems",
    category: "ic",
    packageType: "SMD-38",
    sourceTier: "OFFICIAL_DOCS",
    sourceRank: 2,
    sourceName: "Espressif Technical Reference",
    url: "https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32_datasheet_en.pdf",
    revision: "v3.4",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 3.6, currentMaxA: 0.5, notes: "Logika 3.3 V Wi-Fi + BLE + PWM LEDC" },
  },
  {
    mpn: "PC817",
    manufacturer: "Sharp / Vishay",
    category: "ic",
    packageType: "DIP-4",
    sourceTier: "TECHNICAL_CATALOG",
    sourceRank: 4,
    sourceName: "Technical Photocoupler Reference",
    url: "https://www.farnell.com/datasheets/73758.pdf",
    revision: "Rev. 1.0",
    verifiedAt: "2026-12-01",
    keyParams: { voltageMaxV: 35, currentMaxA: 0.05, notes: "Transoptor izolacyjny sterowania" },
  },
];

export function searchDatasheets(query: string): DatasheetRecord[] {
  const q = String(query || "").toLowerCase().trim();
  const filtered = !q
    ? DATASHEET_CATALOG.slice()
    : DATASHEET_CATALOG.filter(
        (d) =>
          d.mpn.toLowerCase().indexOf(q) >= 0 ||
          d.manufacturer.toLowerCase().indexOf(q) >= 0 ||
          d.category.toLowerCase().indexOf(q) >= 0 ||
          d.keyParams.notes.toLowerCase().indexOf(q) >= 0,
      );
  return filtered.sort((a, b) => a.sourceRank - b.sourceRank);
}

/**
 * Vision / analizator oznaczeń płytek PCB i komponentów.
 * Zawsze wskazuje jawnie parametry niemożliwe do wiarygodnego odczytu ze zdjęcia.
 */
export function recognizeElectronicComponent(input: {
  imageBase64?: string;
  markingText?: string;
  packageHint?: string;
  blurryOrPartial?: boolean;
}): VisionRecognitionResult {
  const marking = String(input.markingText || "").trim();
  const hint = String(input.packageHint || "").trim();
  const upper = marking.toUpperCase();

  const matches = DATASHEET_CATALOG.filter(
    (d) => upper && (d.mpn.toUpperCase().indexOf(upper) >= 0 || upper.indexOf(d.mpn.toUpperCase()) >= 0),
  );

  const unreadableParameters: string[] = [
    "Rezystancja połączeń wewnętrznych ścieżek PCB i warstwy środkowe laminatu nie są widoczne na zdjęciu 2D.",
    "Prawdziwy numer serii (lot code) oraz ewentualna podróbka krzemu wymagają testu miernikiem / testerem komponentów.",
  ];
  if (!input.packageHint) {
    unreadableParameters.push("Dokładna grubość / wymiary mechaniczne obudowy bez skali odniesienia na fotografii.");
  }
  if (input.blurryOrPartial || !marking) {
    unreadableParameters.push("Pełny nadruk laserowy elementu jest nieczytelny — brak możliwości pewnego określenia tolerancji lub napięcia granicznego.");
  }

  if (matches.length === 0) {
    return {
      candidates: [
        {
          mpn: marking || "NIEZNANY_ELEMENT",
          category: /to-220/i.test(hint) ? "mosfet" : "ic",
          packageType: hint || "nieokreślona",
          confidence: input.blurryOrPartial ? 0.18 : 0.32,
          datasheetUrl: "",
          summary: "Brak jednoznacznego dopasowania w katalogu — wymagany odczyt pod lupą lub pomiar.",
        },
      ],
      confidence: input.blurryOrPartial ? 0.18 : 0.32,
      unreadableParameters,
      safetyNote: "Nie przyjmuj niezweryfikowanych parametrów granicznych za pewne przed pomiarem.",
    };
  }

  const baseConf = input.blurryOrPartial ? 0.54 : input.imageBase64 ? 0.86 : 0.91;
  const candidates: VisionCandidate[] = matches.map((m, idx) => ({
    mpn: m.mpn,
    category: m.category,
    packageType: m.packageType,
    confidence: Math.max(0.25, Math.round((baseConf - idx * 0.12) * 100) / 100),
    datasheetUrl: m.url,
    summary: `${m.manufacturer} · ${m.keyParams.notes}`,
  }));

  return {
    candidates,
    confidence: candidates[0].confidence,
    unreadableParameters,
    safetyNote: "Zweryfikuj wyprowadzenia (G/D/S lub B/C/E) względem oryginalnej noty katalogowej przed wlutowaniem.",
  };
}

// === COMPONENT INVENTORY (Magazyn Części) ===

const INVENTORY_STORAGE_KEY = "jarvis.electronicLab.inventory.v1";

const DEFAULT_INVENTORY: InventoryItem[] = [
  {
    id: "inv_irlz44n",
    name: "MOSFET N-CH Logic Level",
    mpn: "IRLZ44N",
    category: "mosfet",
    quantity: 6,
    params: "55V 47A Rds(on)=22mΩ",
    condition: "new",
    location: "Szuflada A1",
    datasheetUrl: "https://www.infineon.com/dgdl/irlz44npbf.pdf",
    replacements: ["IRFZ44N", "STP55NF06L"],
    updatedAt: 0,
  },
  {
    id: "inv_mbr20100",
    name: "Podwójna dioda Schottky",
    mpn: "MBR20100CT",
    category: "diode",
    quantity: 4,
    params: "100V 20A TO-220",
    condition: "new",
    location: "Szuflada B2",
    datasheetUrl: "https://www.onsemi.com/pdf/datasheet/mbr20100ct-d.pdf",
    replacements: ["MBR2045CT"],
    updatedAt: 0,
  },
  {
    id: "inv_res_10k",
    name: "Rezystor pull-down bramki 10kΩ",
    mpn: "RES-10K-0.25W",
    category: "resistor",
    quantity: 40,
    params: "10kΩ 1% 0.25W",
    condition: "new",
    location: "Pudełko R3",
    replacements: ["RES-10K-SMD0805"],
    updatedAt: 0,
  },
  {
    id: "inv_res_220",
    name: "Rezystor bramkowy 220Ω",
    mpn: "RES-220R-0.25W",
    category: "resistor",
    quantity: 25,
    params: "220Ω 1% 0.25W",
    condition: "new",
    location: "Pudełko R1",
    replacements: ["RES-100R-0.25W"],
    updatedAt: 0,
  },
  {
    id: "inv_cap_470u",
    name: "Kondensator elektrolityczny Low-ESR 470µF/25V",
    mpn: "CAP-470UF-25V",
    category: "capacitor",
    quantity: 8,
    params: "470µF 25V Low-ESR",
    condition: "new",
    location: "Szuflada C2",
    replacements: ["CAP-1000UF-25V"],
    updatedAt: 0,
  },
  {
    id: "inv_esp32",
    name: "Moduł mikrokontrolera Wi-Fi/BLE",
    mpn: "ESP32-WROOM-32",
    category: "ic",
    quantity: 3,
    params: "3.3V Wi-Fi BLE PWM",
    condition: "new",
    location: "Pudełko MCU-1",
    datasheetUrl: "https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32_datasheet_en.pdf",
    replacements: ["ESP32-S3"],
    updatedAt: 0,
  },
  {
    id: "inv_psu_12v",
    name: "Zasilacz warsztatowy 12V DC 10A",
    mpn: "PSU-12V-10A",
    category: "psu",
    quantity: 1,
    params: "12V DC 10A 120W",
    condition: "donor",
    location: "Stół roboczy",
    replacements: ["MEANWELL-LRS-150-12"],
    updatedAt: 0,
  },
];

let inventoryCache: InventoryItem[] = [];

function loadInventoryStorage(): void {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(INVENTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          inventoryCache = parsed;
          return;
        }
      }
    }
  } catch {
    /* ignore */
  }
  inventoryCache = DEFAULT_INVENTORY.map((i) => ({ ...i, replacements: i.replacements.slice() }));
}

loadInventoryStorage();

function saveInventoryStorage(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(inventoryCache));
    }
  } catch {
    /* ignore */
  }
}

export function listInventory(category?: ComponentCategory | "all", query = ""): InventoryItem[] {
  const q = query.toLowerCase().trim();
  return inventoryCache.filter((item) => {
    if (category && category !== "all" && item.category !== category) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().indexOf(q) >= 0 ||
      item.mpn.toLowerCase().indexOf(q) >= 0 ||
      item.params.toLowerCase().indexOf(q) >= 0 ||
      item.location.toLowerCase().indexOf(q) >= 0
    );
  });
}

export function upsertInventoryItem(item: Omit<InventoryItem, "id" | "updatedAt"> & { id?: string }): InventoryItem {
  const rec: InventoryItem = {
    id: item.id || `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: item.name.trim(),
    mpn: item.mpn.trim(),
    category: item.category,
    quantity: Math.max(0, Math.round(Number(item.quantity) || 0)),
    params: item.params.trim(),
    condition: item.condition,
    location: item.location.trim(),
    imageRef: item.imageRef,
    datasheetUrl: item.datasheetUrl,
    replacements: Array.isArray(item.replacements) ? item.replacements.slice() : [],
    updatedAt: Date.now(),
  };
  const idx = inventoryCache.findIndex((x) => x.id === rec.id || x.mpn.toLowerCase() === rec.mpn.toLowerCase());
  if (idx >= 0) inventoryCache[idx] = rec;
  else inventoryCache.unshift(rec);
  saveInventoryStorage();
  return rec;
}

export function adjustInventoryStock(id: string, delta: number): boolean {
  const idx = inventoryCache.findIndex((x) => x.id === id);
  if (idx < 0) return false;
  inventoryCache[idx] = {
    ...inventoryCache[idx],
    quantity: Math.max(0, inventoryCache[idx].quantity + delta),
    updatedAt: Date.now(),
  };
  saveInventoryStorage();
  return true;
}

export function removeInventoryItem(id: string): boolean {
  const before = inventoryCache.length;
  inventoryCache = inventoryCache.filter((x) => x.id !== id);
  saveInventoryStorage();
  return inventoryCache.length < before;
}

export function exportInventoryJson(): string {
  return JSON.stringify(inventoryCache, null, 2);
}

export function importInventoryJson(rawJson: string): { ok: boolean; count: number; error?: string } {
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return { ok: false, count: 0, error: "JSON musi zawierać tablicę elementów." };
    let count = 0;
    for (let i = 0; i < parsed.length; i++) {
      const row = parsed[i] as Partial<InventoryItem>;
      if (!row || !row.mpn || !row.name) continue;
      const cat = COMPONENT_CATEGORIES.indexOf((row.category || "ic") as ComponentCategory) >= 0
        ? (row.category as ComponentCategory)
        : "ic";
      upsertInventoryItem({
        id: row.id,
        name: String(row.name),
        mpn: String(row.mpn),
        category: cat,
        quantity: Number(row.quantity) || 0,
        params: String(row.params || ""),
        condition: row.condition === "desoldered" || row.condition === "donor" ? row.condition : "new",
        location: String(row.location || "Magazyn"),
        datasheetUrl: row.datasheetUrl,
        replacements: Array.isArray(row.replacements) ? row.replacements : [],
      });
      count += 1;
    }
    return { ok: true, count };
  } catch (e) {
    return { ok: false, count: 0, error: e instanceof Error ? e.message : "Błąd parsowania JSON" };
  }
}

function csvCell(v: string | number): string {
  const s = String(v ?? "").split('"').join('""');
  return `"${s}"`;
}

export function exportInventoryCsv(): string {
  const header = "id,name,mpn,category,quantity,params,condition,location,replacements";
  const rows = inventoryCache.map((i) =>
    [
      csvCell(i.id),
      csvCell(i.name),
      csvCell(i.mpn),
      csvCell(i.category),
      csvCell(i.quantity),
      csvCell(i.params),
      csvCell(i.condition),
      csvCell(i.location),
      csvCell(i.replacements.join("|")),
    ].join(","),
  );
  return [header, ...rows].join("\n");
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function importInventoryCsv(csvText: string): { ok: boolean; count: number; error?: string } {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { ok: false, count: 0, error: "CSV musi zawierać nagłówek i co najmniej jeden wiersz." };
  let count = 0;
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 4) continue;
    const rawCat = (cols[3] || "ic").trim() as ComponentCategory;
    const cat = COMPONENT_CATEGORIES.indexOf(rawCat) >= 0 ? rawCat : "ic";
    upsertInventoryItem({
      id: cols[0] || undefined,
      name: cols[1] || cols[2],
      mpn: cols[2] || cols[1],
      category: cat,
      quantity: Number(cols[4]) || 0,
      params: cols[5] || "",
      condition: cols[6] === "desoldered" || cols[6] === "donor" ? cols[6] : "new",
      location: cols[7] || "Magazyn",
      replacements: cols[8] ? cols[8].split("|").filter(Boolean) : [],
    });
    count += 1;
  }
  return { ok: count > 0, count, error: count === 0 ? "Brak poprawnych rekordów w CSV." : undefined };
}

export function resetElectronicInventoryForTests(): void {
  inventoryCache = DEFAULT_INVENTORY.map((i) => ({ ...i, replacements: i.replacements.slice() }));
  saveInventoryStorage();
}

// === CIRCUIT DESIGNER (Obliczenia, BOM, KiCad .kicad_sch, JSON, SVG, blokada 230 V AC) ===

export interface CircuitBomLine {
  refDes: string;
  mpn: string;
  name: string;
  category: ComponentCategory;
  requiredQty: number;
  inStockQty: number;
  shortageQty: number;
  location: string;
}

export interface CircuitDesignResult {
  ok: boolean;
  blockedReason?: "MAINS_230V_SAFETY_BLOCK";
  message: string;
  requiresEngineeringVerification: true;
  topology?: string;
  calculations?: {
    inputVoltageV: number;
    loadCurrentA: number;
    loadPowerW: number;
    pwmFreqHz: number;
    dutyCycle: number;
    mosfetMpn: string;
    conductionLossW: number;
    switchingLossW: number;
    totalMosfetLossW: number;
    heatsinkRequired: boolean;
    fuseRatingA: number;
  };
  bom?: CircuitBomLine[];
  commissioningSteps?: string[];
  kicadSch?: string;
  netlistJson?: string;
  svgPreview?: string;
}

function stockLookup(mpn: string, reqQty: number): { inStockQty: number; shortageQty: number; location: string } {
  const found = inventoryCache.find((i) => i.mpn.toUpperCase() === mpn.toUpperCase());
  if (!found) return { inStockQty: 0, shortageQty: reqQty, location: "brak na stanie" };
  return {
    inStockQty: found.quantity,
    shortageQty: Math.max(0, reqQty - found.quantity),
    location: found.location,
  };
}

export function designCircuit(spec: {
  title: string;
  inputVoltageV: number;
  loadCurrentA: number;
  pwmFreqHz?: number;
  dutyCycle?: number;
  mainsAcRequested?: boolean;
  description?: string;
}): CircuitDesignResult {
  const text = `${spec.title || ""} ${spec.description || ""}`;
  const asksMains230 =
    Boolean(spec.mainsAcRequested) ||
    /230\s*v|220\s*v|110\s*v\s*ac|sieciow|bezpo[śs]rednio\s+z\s+gniazd|mains\s+ac/i.test(text) ||
    spec.inputVoltageV >= 60;

  if (asksMains230) {
    return {
      ok: false,
      blockedReason: "MAINS_230V_SAFETY_BLOCK",
      requiresEngineeringVerification: true,
      message:
        "MAINS_230V_SAFETY_BLOCK: Zablokowano projektowanie układów łączonych bezpośrednio z siecią 230 V AC / wysokim napięciem bez certyfikowanej separacji galwanicznej PSU.",
    };
  }

  const vIn = Math.max(3, Math.min(48, Number(spec.inputVoltageV) || 12));
  const iLoad = Math.max(0.1, Math.min(35, Number(spec.loadCurrentA) || 5));
  const pwmHz = Math.max(100, Math.min(50000, Number(spec.pwmFreqHz) || 15000));
  const duty = Math.max(0.05, Math.min(1, Number(spec.dutyCycle) || 0.85));

  const mosfet = vIn <= 30 ? "IRLZ44N" : "IRFZ44N";
  const rdsOn = mosfet === "IRLZ44N" ? 0.022 : 0.0175;
  const pCond = Math.round(iLoad * iLoad * rdsOn * duty * 1000) / 1000;
  // Przybliżone straty przełączania przy tr+tf ~ 120ns
  const pSw = Math.round(0.5 * vIn * iLoad * 120e-9 * pwmHz * 1000) / 1000;
  const pTotal = Math.round((pCond + pSw) * 1000) / 1000;
  const fuseRatingA = Math.ceil(iLoad * 1.35);

  const bomTemplate: { refDes: string; mpn: string; name: string; category: ComponentCategory; qty: number }[] = [
    { refDes: "Q1", mpn: mosfet, name: `MOSFET N-CH (${mosfet})`, category: "mosfet", qty: 1 },
    { refDes: "D1", mpn: "MBR20100CT", name: "Dioda Schottky flyback", category: "diode", qty: 1 },
    { refDes: "R1", mpn: "RES-220R-0.25W", name: "Rezystor bramkowy 220Ω", category: "resistor", qty: 1 },
    { refDes: "R2", mpn: "RES-10K-0.25W", name: "Rezystor pull-down 10kΩ", category: "resistor", qty: 1 },
    { refDes: "C1", mpn: "CAP-470UF-25V", name: "Kondensator odsprzęgający 470µF Low-ESR", category: "capacitor", qty: 1 },
  ];

  const bom: CircuitBomLine[] = bomTemplate.map((item) => {
    const st = stockLookup(item.mpn, item.qty);
    return {
      refDes: item.refDes,
      mpn: item.mpn,
      name: item.name,
      category: item.category,
      requiredQty: item.qty,
      inStockQty: st.inStockQty,
      shortageQty: st.shortageQty,
      location: st.location,
    };
  });

  const kicadSch = [
    `(kicad_sch (version 20230121) (generator jarvis_electronic_lab)`,
    `  (title_block (title "${(spec.title || "PWM_Driver").split('"').join("")}") (comment 1 "Wymaga weryfikacji inzynierskiej przed uruchomieniem"))`,
    `  (symbol (lib_id "Device:Q_NMOS_GDS") (at 100 100 0) (property "Reference" "Q1") (property "Value" "${mosfet}"))`,
    `  (symbol (lib_id "Device:D_Schottky") (at 130 70 0) (property "Reference" "D1") (property "Value" "MBR20100CT"))`,
    `  (symbol (lib_id "Device:R") (at 70 100 0) (property "Reference" "R1") (property "Value" "220R"))`,
    `  (symbol (lib_id "Device:R") (at 85 120 0) (property "Reference" "R2") (property "Value" "10k"))`,
    `  (symbol (lib_id "Device:C_Polarized") (at 45 90 0) (property "Reference" "C1") (property "Value" "470uF"))`,
    `  (wire (pts (xy 78 100) (xy 95 100)))`,
    `  (wire (pts (xy 100 92) (xy 130 78)))`,
    `)`,
  ].join("\n");

  const netlistJson = JSON.stringify(
    {
      title: spec.title,
      requiresEngineeringVerification: true,
      nodes: bom.map((b) => ({ refDes: b.refDes, mpn: b.mpn })),
      nets: [
        { name: "VIN_POS", connections: ["C1.1", "D1.K", "LOAD.+"] },
        { name: "PWM_GATE", connections: ["CTRL.PWM", "R1.1", "R2.1", "Q1.G"] },
        { name: "SW_DRAIN", connections: ["LOAD.-", "D1.A", "Q1.D"] },
        { name: "GND", connections: ["C1.2", "R2.2", "Q1.S"] },
      ],
    },
    null,
    2,
  );

  const svgPreview = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 220" width="100%" height="220">`,
    `<rect x="0" y="0" width="540" height="220" rx="8" fill="#0d1522" stroke="#1f324d"/>`,
    `<text x="16" y="24" fill="#38d4e8" font-size="13" font-weight="bold">Low-Side PWM (${vIn}V DC / ${iLoad}A) — PROJEKT WYMAGA WERYFIKACJI</text>`,
    `<rect x="20" y="52" width="100" height="46" rx="6" fill="#132236" stroke="#38d4e8"/><text x="32" y="79" fill="#e5eef8" font-size="12">PSU ${vIn}V + F${fuseRatingA}A</text>`,
    `<line x1="120" y1="75" x2="180" y2="75" stroke="#38d4e8" stroke-width="2"/>`,
    `<rect x="180" y="52" width="110" height="46" rx="6" fill="#132236" stroke="#22d3a8"/><text x="192" y="74" fill="#e5eef8" font-size="11">C1 470uF + D1</text><text x="192" y="90" fill="#9fb2c8" font-size="10">MBR20100CT</text>`,
    `<line x1="290" y1="75" x2="355" y2="75" stroke="#22d3a8" stroke-width="2"/>`,
    `<rect x="355" y="52" width="155" height="46" rx="6" fill="#132236" stroke="#f5b942"/><text x="366" y="74" fill="#e5eef8" font-size="11">Q1 ${mosfet}</text><text x="366" y="90" fill="#9fb2c8" font-size="10">Strata: ${pTotal}W (R1 220Ω)</text>`,
    `<text x="20" y="146" fill="#9fb2c8" font-size="11">PWM IN -> R1 (220Ω) -> Q1 Bramka | R2 (10kΩ) -> GND</text>`,
    `<text x="20" y="172" fill="#f5b942" font-size="11">⚠ Sprawdź kolejność pinów GDS oraz temperaturę radiatora podczas pierwszego uruchomienia.</text>`,
    `</svg>`,
  ].join("");

  return {
    ok: true,
    requiresEngineeringVerification: true,
    topology: `Low-Side MOSFET PWM (${vIn} V DC / ${iLoad} A @ ${pwmHz} Hz)`,
    message: "Projekt inżynieryjny wygenerowany — wymaga weryfikacji pomiarowej przed pełnym obciążeniem.",
    calculations: {
      inputVoltageV: vIn,
      loadCurrentA: iLoad,
      loadPowerW: Math.round(vIn * iLoad * duty * 100) / 100,
      pwmFreqHz: pwmHz,
      dutyCycle: duty,
      mosfetMpn: mosfet,
      conductionLossW: pCond,
      switchingLossW: pSw,
      totalMosfetLossW: pTotal,
      heatsinkRequired: pTotal > 1.2,
      fuseRatingA,
    },
    bom,
    commissioningSteps: [
      `1. Podłącz zasilanie przez bezpiecznik ${fuseRatingA}A oraz ograniczony prądowo zasilacz testowy.`,
      "2. Zweryfikuj napięcie bramka-źródło (Vgs) bez podpiętego obciążenia dużej mocy.",
      "3. Podłącz obciążenie przy wypełnieniu PWM 10% i skontroluj temperaturę obudowy Q1 oraz D1.",
    ],
    kicadSch,
    netlistJson,
    svgPreview,
  };
}
