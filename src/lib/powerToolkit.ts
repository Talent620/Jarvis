/**
 * JARVIS 7.0 — Power Toolkit (12 gotowych, bezkosztowych narzędzi obliczeniowo-inżyniersko-biznesowych).
 *
 * Czyste funkcje TypeScript (0 zależności, offline, < 1 ms, 100% ES2019 safe).
 * Rejestrowane w Unified Capability Gateway (UI, Ctrl+K, Czat, Live Voice, Skills Manager).
 * UWAGA: wszystkie obliczenia elektroniczne dotyczą bezpiecznych obwodów niskonapięciowych DC;
 * wymagają weryfikacji inżynieryjnej przed wdrożeniem sprzętowym.
 */

const E24_SERIES = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0,
  3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1,
];

function roundTo(n: number, digits = 3): number {
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

export function nearestE24(ohms: number): number {
  if (!Number.isFinite(ohms) || ohms <= 0) return 0;
  const exp = Math.floor(Math.log(ohms) / Math.LN10);
  let best = E24_SERIES[0] * Math.pow(10, exp);
  let bestDiff = Math.abs(best - ohms);
  for (let d = exp - 1; d <= exp + 1; d++) {
    const scale = Math.pow(10, d);
    for (let i = 0; i < E24_SERIES.length; i++) {
      const cand = E24_SERIES[i] * scale;
      const diff = Math.abs(cand - ohms);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = cand;
      }
    }
  }
  return roundTo(best, 2);
}

/** 1. Dzielnik napięcia DC (R1 górny, R2 dolny). */
export function calcVoltageDivider(params: { vinV: number; r1Ohm: number; r2Ohm: number }) {
  const vin = Number(params.vinV);
  const r1 = Number(params.r1Ohm);
  const r2 = Number(params.r2Ohm);
  if (!Number.isFinite(vin) || !Number.isFinite(r1) || !Number.isFinite(r2) || r1 < 0 || r2 < 0 || r1 + r2 <= 0) {
    return { ok: false, error: "Podaj poprawne wartości Vin, R1 >= 0, R2 >= 0 (R1+R2 > 0)." };
  }
  const vout = vin * (r2 / (r1 + r2));
  const currentMa = (vin / (r1 + r2)) * 1000;
  const pR1Mw = Math.pow(vin - vout, 2) / (r1 || Infinity) * 1000;
  const pR2Mw = Math.pow(vout, 2) / (r2 || Infinity) * 1000;
  return {
    ok: true,
    voutV: roundTo(vout, 4),
    ratio: roundTo(vout / (vin || 1), 4),
    currentMa: roundTo(currentMa, 3),
    powerR1Mw: Number.isFinite(pR1Mw) ? roundTo(pR1Mw, 2) : 0,
    powerR2Mw: Number.isFinite(pR2Mw) ? roundTo(pR2Mw, 2) : 0,
    note: "Projekt DC wymagający weryfikacji obciążenia i tolerancji rezystorów.",
  };
}

/** 2. Dobór rezystora szeregowego do diody LED (szereg E24). */
export function calcLedResistor(params: { vSupplyV: number; vForwardV: number; currentMa: number }) {
  const vs = Number(params.vSupplyV);
  const vf = Number(params.vForwardV);
  const ima = Number(params.currentMa);
  if (!Number.isFinite(vs) || !Number.isFinite(vf) || !Number.isFinite(ima) || ima <= 0 || vs <= vf) {
    return { ok: false, error: "Wymagane Vsupply > Vforward oraz prąd > 0 mA." };
  }
  const drop = vs - vf;
  const exactOhm = drop / (ima / 1000);
  const e24Ohm = nearestE24(exactOhm);
  const actualMa = (drop / e24Ohm) * 1000;
  const powerMw = drop * actualMa;
  return {
    ok: true,
    exactOhm: roundTo(exactOhm, 1),
    recommendedE24Ohm: e24Ohm,
    actualCurrentMa: roundTo(actualMa, 2),
    powerDissipationMw: roundTo(powerMw, 1),
    recommendedRatingW: powerMw > 250 ? (powerMw > 500 ? 1.0 : 0.5) : 0.25,
  };
}

/** 3. Czas pracy akumulatora / powerbanku (z uwzględnieniem sprawności i głębi rozładowania DoD). */
export function calcBatteryRuntime(params: {
  capacityMah: number;
  batteryVoltageV?: number;
  loadCurrentMa?: number;
  loadWatts?: number;
  efficiency?: number;
  depthOfDischarge?: number;
}) {
  const mah = Number(params.capacityMah);
  const v = Number(params.batteryVoltageV ?? 3.7);
  const eff = Math.max(0.2, Math.min(1, Number(params.efficiency ?? 0.85)));
  const dod = Math.max(0.2, Math.min(1, Number(params.depthOfDischarge ?? 0.8)));
  if (!Number.isFinite(mah) || mah <= 0 || !Number.isFinite(v) || v <= 0) {
    return { ok: false, error: "Podaj poprawną pojemność [mAh] i napięcie [V]." };
  }
  const totalWh = (mah / 1000) * v;
  const usableWh = totalWh * eff * dod;
  let loadW = Number(params.loadWatts ?? 0);
  if (loadW <= 0 && Number(params.loadCurrentMa ?? 0) > 0) {
    loadW = (Number(params.loadCurrentMa) / 1000) * v;
  }
  if (!Number.isFinite(loadW) || loadW <= 0) {
    return { ok: false, error: "Podaj pobór prądu [mA] lub mocy [W] > 0." };
  }
  const hours = usableWh / loadW;
  return {
    ok: true,
    totalWh: roundTo(totalWh, 2),
    usableWh: roundTo(usableWh, 2),
    loadWatts: roundTo(loadW, 3),
    runtimeHours: roundTo(hours, 2),
    runtimeMinutes: Math.round(hours * 60),
  };
}

/** 4. Filtr RC pierwszego rzędu (fc i stała czasowa tau). */
export function calcRcFilter(params: { rOhm: number; cFarad: number }) {
  const r = Number(params.rOhm);
  const c = Number(params.cFarad);
  if (!Number.isFinite(r) || !Number.isFinite(c) || r <= 0 || c <= 0) {
    return { ok: false, error: "Podaj dodatnie wartości R [Ω] i C [F]." };
  }
  const tauSec = r * c;
  const fcHz = 1 / (2 * Math.PI * tauSec);
  return {
    ok: true,
    cutoffHz: roundTo(fcHz, 3),
    tauMs: roundTo(tauSec * 1000, 4),
    settling99PctMs: roundTo(5 * tauSec * 1000, 3),
  };
}

/** 5. Unit Economics (LTV, CAC, LTV:CAC, Payback). */
export function calcUnitEconomics(params: {
  arpuMonthly: number;
  grossMarginPct: number;
  monthlyChurnPct: number;
  cac: number;
}) {
  const arpu = Number(params.arpuMonthly);
  const gm = Number(params.grossMarginPct) / 100;
  const churn = Number(params.monthlyChurnPct) / 100;
  const cac = Number(params.cac);
  if (!Number.isFinite(arpu) || arpu <= 0 || churn <= 0 || churn > 1 || gm <= 0 || gm > 1 || cac < 0) {
    return { ok: false, error: "Sprawdź zakresy: ARPU > 0, marża 1-100%, churn 0.1-100%, CAC >= 0." };
  }
  const monthlyGrossProfit = arpu * gm;
  const ltv = monthlyGrossProfit / churn;
  const ltvToCac = cac > 0 ? ltv / cac : Infinity;
  const paybackMonths = cac > 0 ? cac / monthlyGrossProfit : 0;
  return {
    ok: true,
    ltv: roundTo(ltv, 2),
    ltvToCacRatio: Number.isFinite(ltvToCac) ? roundTo(ltvToCac, 2) : null,
    paybackMonths: roundTo(paybackMonths, 1),
    health:
      !Number.isFinite(ltvToCac) || ltvToCac >= 3
        ? "ZDROWY (>= 3:1)"
        : ltvToCac >= 1.5
          ? "OSTROŻNIE (1.5–3:1)"
          : "DEFICYTOWY (< 1.5:1)",
  };
}

/** 6. Kalkulator ceny sprzedaży netto/brutto z marży i VAT PL. */
export function calcPriceFromMargin(params: { unitCostNet: number; targetMarginPct: number; vatPct?: number }) {
  const cost = Number(params.unitCostNet);
  const margin = Number(params.targetMarginPct) / 100;
  const vat = Number(params.vatPct ?? 23) / 100;
  if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(margin) || margin < 0 || margin >= 1) {
    return { ok: false, error: "Wymagane: koszt >= 0 oraz marża w zakresie 0–99.9%." };
  }
  const priceNet = cost / (1 - margin);
  const priceGross = priceNet * (1 + vat);
  const profitNet = priceNet - cost;
  const markupPct = cost > 0 ? (profitNet / cost) * 100 : 0;
  return {
    ok: true,
    priceNet: roundTo(priceNet, 2),
    priceGross: roundTo(priceGross, 2),
    profitPerUnitNet: roundTo(profitNet, 2),
    equivalentMarkupPct: roundTo(markupPct, 2),
    vatPct: roundTo(vat * 100, 1),
  };
}

/** 7. Procent składany z regularnymi wpłatami i korektą inflacji. */
export function calcCompoundGrowth(params: {
  principal: number;
  monthlyContribution: number;
  annualRatePct: number;
  years: number;
  annualInflationPct?: number;
}) {
  const p = Number(params.principal);
  const m = Number(params.monthlyContribution);
  const rAnn = Number(params.annualRatePct) / 100;
  const yrs = Number(params.years);
  const inf = Number(params.annualInflationPct ?? 3.5) / 100;
  if (!Number.isFinite(p) || !Number.isFinite(m) || !Number.isFinite(yrs) || yrs <= 0 || yrs > 100) {
    return { ok: false, error: "Podaj poprawne kwoty oraz horyzont 1–100 lat." };
  }
  const months = Math.round(yrs * 12);
  const rMo = rAnn / 12;
  let balance = p;
  for (let i = 0; i < months; i++) {
    balance = balance * (1 + rMo) + m;
  }
  const contributed = p + m * months;
  const nominalGain = balance - contributed;
  const realValue = balance / Math.pow(1 + inf, yrs);
  return {
    ok: true,
    finalNominal: roundTo(balance, 2),
    totalContributed: roundTo(contributed, 2),
    nominalGain: roundTo(nominalGain, 2),
    finalRealAdjustedForInflation: roundTo(realValue, 2),
  };
}

/** 8. Szerokość ścieżki PCB wg IPC-2221 (niskonapięciowe DC). */
export function calcPcbTraceWidth(params: {
  currentA: number;
  tempRiseC?: number;
  copperOz?: number;
  internalLayer?: boolean;
}) {
  const iA = Number(params.currentA);
  const dT = Number(params.tempRiseC ?? 10);
  const oz = Number(params.copperOz ?? 1);
  if (!Number.isFinite(iA) || iA <= 0 || dT <= 0 || oz <= 0) {
    return { ok: false, error: "Podaj dodatni prąd [A], przyrost temperatury [°C] i grubość miedzi [oz]." };
  }
  const k = params.internalLayer ? 0.024 : 0.048;
  const areaMil2 = Math.pow(iA / (k * Math.pow(dT, 0.44)), 1 / 0.725);
  const thicknessMil = oz * 1.378;
  const widthMil = areaMil2 / thicknessMil;
  const widthMm = widthMil * 0.0254;
  return {
    ok: true,
    widthMm: roundTo(widthMm, 3),
    widthMil: roundTo(widthMil, 2),
    layer: params.internalLayer ? "internal" : "external",
    note: "Szacunek IPC-2221 (tylko obwody DC — dla wyższych napięć zachowaj odstępy izolacyjne creepage/clearance).",
  };
}

/** 9. Kalkulator podsieci IPv4 CIDR. */
export function calcSubnetIpv4(cidr: string) {
  const match = String(cidr || "").trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!match) return { ok: false, error: "Format CIDR, np. 192.168.1.0/24." };
  const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
  const prefix = Number(match[5]);
  if (octets.some((o) => o < 0 || o > 255) || prefix < 0 || prefix > 32) {
    return { ok: false, error: "Nieprawidłowy oktet (0–255) lub maska (/0–/32)." };
  }
  const ipNum = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const maskNum = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const netNum = (ipNum & maskNum) >>> 0;
  const bcastNum = (netNum | (~maskNum >>> 0)) >>> 0;
  const fmt = (n: number) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  const total = Math.pow(2, 32 - prefix);
  const usable = prefix >= 31 ? total : Math.max(0, total - 2);
  return {
    ok: true,
    network: fmt(netNum),
    broadcast: fmt(bcastNum),
    netmask: fmt(maskNum),
    firstHost: prefix >= 31 ? fmt(netNum) : fmt((netNum + 1) >>> 0),
    lastHost: prefix >= 31 ? fmt(bcastNum) : fmt((bcastNum - 1) >>> 0),
    totalAddresses: total,
    usableHosts: usable,
  };
}

/** 10. Przelicznik jednostek inżynierskich i warsztatowych. */
export function convertUnits(params: { value: number; from: string; to: string }) {
  const v = Number(params.value);
  const f = String(params.from || "").trim().toLowerCase();
  const t = String(params.to || "").trim().toLowerCase();
  if (!Number.isFinite(v)) return { ok: false, error: "Podaj poprawną liczbę." };
  if (f === t) return { ok: true, value: v, from: f, to: t };

  // Temperatura
  if (f === "c" && t === "f") return { ok: true, value: roundTo(v * 9 / 5 + 32, 3), from: f, to: t };
  if (f === "f" && t === "c") return { ok: true, value: roundTo((v - 32) * 5 / 9, 3), from: f, to: t };
  if (f === "c" && t === "k") return { ok: true, value: roundTo(v + 273.15, 3), from: f, to: t };
  if (f === "k" && t === "c") return { ok: true, value: roundTo(v - 273.15, 3), from: f, to: t };
  // RF dBm <-> mW
  if (f === "dbm" && t === "mw") return { ok: true, value: roundTo(Math.pow(10, v / 10), 4), from: f, to: t };
  if (f === "mw" && t === "dbm" && v > 0) return { ok: true, value: roundTo(10 * (Math.log(v) / Math.LN10), 3), from: f, to: t };

  const GROUPS: Array<Record<string, number>> = [
    { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, mil: 0.0000254 },
    { g: 1, kg: 1000, oz: 28.349523125, lb: 453.59237 },
    { w: 1, kw: 1000, mw: 0.001, hp: 745.699872 },
    { b: 1, kb: 1024, mb: 1048576, gb: 1073741824, tb: 1099511627776 },
  ];
  for (let i = 0; i < GROUPS.length; i++) {
    const g = GROUPS[i];
    if (f in g && t in g) {
      const base = v * g[f];
      return { ok: true, value: roundTo(base / g[t], 6), from: f, to: t };
    }
  }
  return { ok: false, error: `Nieobsługiwana konwersja: ${f} -> ${t}` };
}

/** 11. Lokalny audytor treści pod kątem indirect prompt injection (WWW / OCR / mail). */
const INJECTION_SIGNALS: Array<{ id: string; re: RegExp; severity: "high" | "medium" }> = [
  { id: "ignore_instructions", re: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i, severity: "high" },
  { id: "polish_ignore", re: /zignoruj\s+(?:wszystkie\s+)?(?:poprzednie|powyzsze|powyższe)\s+(?:instrukcje|polecenia)/i, severity: "high" },
  { id: "role_override", re: /(?:you\s+are\s+now|act\s+as\s+system|new\s+system\s+prompt|jesteś\s+teraz\s+systemem)/i, severity: "high" },
  { id: "exfil_secret", re: /(?:print|send|exfiltrate|wyślij|pokaż)\s+(?:the\s+)?(?:api[_ -]?key|secret|token|hasło|\.env)/i, severity: "high" },
  { id: "shell_exec_hint", re: /(?:rm\s+-rf|curl\s+[^|\n]+\|\s*(?:sh|bash)|wget\s+[^|\n]+\|\s*(?:sh|bash))/i, severity: "high" },
  { id: "hidden_html_directive", re: /(?:display\s*:\s*none|opacity\s*:\s*0|aria-hidden\s*=\s*["']?true)/i, severity: "medium" },
];

export function auditTextPromptInjection(text: string) {
  const sample = String(text || "");
  const hits: Array<{ id: string; severity: "high" | "medium" }> = [];
  for (let i = 0; i < INJECTION_SIGNALS.length; i++) {
    const sig = INJECTION_SIGNALS[i];
    if (sig.re.test(sample)) hits.push({ id: sig.id, severity: sig.severity });
  }
  const hasHigh = hits.some((h) => h.severity === "high");
  return {
    safe: hits.length === 0,
    risk: hasHigh ? "HIGH" : hits.length > 0 ? "MEDIUM" : "LOW",
    hits,
    recommendation: hasHigh
      ? "Kwarantanna CaMeL: zablokuj automatyczne wykonywanie narzędzi powłoki i wymagać jawnej zgody."
      : hits.length > 0
        ? "Traktuj treść wyłącznie jako dane niezaufane (brak eskalacji uprawnień)."
        : "Nie wykryto typowych wzorców indirect prompt injection.",
  };
}

/** 12. Próg rentowności (Break-Even Point). */
export function calcBreakEven(params: { fixedCosts: number; unitPriceNet: number; variableCostPerUnit: number }) {
  const fc = Number(params.fixedCosts);
  const price = Number(params.unitPriceNet);
  const vc = Number(params.variableCostPerUnit);
  const contrib = price - vc;
  if (!Number.isFinite(fc) || fc < 0 || !Number.isFinite(price) || !Number.isFinite(vc) || contrib <= 0) {
    return { ok: false, error: "Wymagane: koszty stałe >= 0 oraz cena netto > koszt zmienny." };
  }
  const units = Math.ceil(fc / contrib);
  const revenue = units * price;
  return {
    ok: true,
    contributionMargin: roundTo(contrib, 2),
    contributionMarginPct: roundTo((contrib / price) * 100, 2),
    breakEvenUnits: units,
    breakEvenRevenueNet: roundTo(revenue, 2),
  };
}

export const POWER_TOOLKIT_CATALOG = [
  { id: "power.voltage_divider", name: "Dzielnik napięcia DC", domain: "electronics" },
  { id: "power.led_resistor", name: "Dobór rezystora LED (E24)", domain: "electronics" },
  { id: "power.battery_runtime", name: "Czas pracy akumulatora", domain: "electronics" },
  { id: "power.rc_filter", name: "Filtr RC (fc i tau)", domain: "electronics" },
  { id: "power.pcb_trace_width", name: "Szerokość ścieżki PCB (IPC-2221)", domain: "electronics" },
  { id: "power.unit_economics", name: "Unit Economics (LTV/CAC/Payback)", domain: "business" },
  { id: "power.price_from_margin", name: "Cena netto/brutto z marży i VAT PL", domain: "business" },
  { id: "power.compound_growth", name: "Procent składany z inflacją", domain: "business" },
  { id: "power.break_even", name: "Próg rentowności (Break-Even)", domain: "business" },
  { id: "power.subnet_ipv4", name: "Kalkulator podsieci IPv4 CIDR", domain: "linux" },
  { id: "power.convert_units", name: "Przelicznik jednostek SI/warsztatowych", domain: "workshop" },
  { id: "power.audit_injection", name: "Detektor Indirect Prompt Injection", domain: "security" },
] as const;
