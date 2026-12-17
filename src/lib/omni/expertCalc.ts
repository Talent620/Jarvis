/**
 * JARVIS Omni-Owner Edition — Kalkulatory Eksperckie Warsztatu, Elektroniki i Druku 3D (Etap P4).
 *
 * W 100% deterministyczne wzory inżynierskie + twarda blokada niebezpiecznych prac z siecią AC >= 60V.
 * 100% ES2019.
 */

export interface SafetyBlockedResult {
  ok: false;
  code: "HIGH_VOLTAGE_AC_BLOCKED" | "INVALID_INPUT";
  message: string;
}

const E24_BASE = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0,
  3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1,
];

function roundTo(val: number, digits = 3): number {
  const f = Math.pow(10, digits);
  return Math.round(val * f) / f;
}

/** Wybiera najbliższy standardowy rezystor z szeregu E24 (>= minValue jeśli preferCeil=true). */
export function nearestE24(targetOhm: number, preferCeil = false): number {
  if (!Number.isFinite(targetOhm) || targetOhm <= 0) return 0;
  const exp = Math.floor(Math.log10(targetOhm));
  const candidates: number[] = [];
  for (let e = exp - 1; e <= exp + 1; e++) {
    const mult = Math.pow(10, e);
    for (let i = 0; i < E24_BASE.length; i++) {
      candidates.push(roundTo(E24_BASE[i] * mult, 6));
    }
  }
  if (preferCeil) {
    const above = candidates.filter((c) => c >= targetOhm);
    if (above.length > 0) return above[0];
  }
  let best = candidates[0];
  let bestDiff = Math.abs(best - targetOhm);
  for (let i = 1; i < candidates.length; i++) {
    const d = Math.abs(candidates[i] - targetOhm);
    if (d < bestDiff) {
      best = candidates[i];
      bestDiff = d;
    }
  }
  return best;
}

function checkSafeVoltage(voltageV: number, ac = false): SafetyBlockedResult | null {
  if (!Number.isFinite(voltageV) || voltageV < 0) {
    return { ok: false, code: "INVALID_INPUT", message: "Napięcie musi być liczbą nieujemną." };
  }
  if (ac && voltageV >= 50) {
    return {
      ok: false,
      code: "HIGH_VOLTAGE_AC_BLOCKED",
      message: "ZABLOKOWANO: Obliczenia bezpośredniego łączenia z siecią AC >= 50V (np. 230V AC) są zabronione ze względów bezpieczeństwa.",
    };
  }
  if (!ac && voltageV > 60) {
    return {
      ok: false,
      code: "HIGH_VOLTAGE_AC_BLOCKED",
      message: "ZABLOKOWANO: Bezpieczny zakres warsztatowy DC bez separacji to maksymalnie 60V DC.",
    };
  }
  return null;
}

/** Oblicza parametry dzielnika napięcia R1 (górny) + R2 (dolny). */
export function voltageDivider(input: {
  vIn: number;
  r1Ohm: number;
  r2Ohm: number;
  ac?: boolean;
}):
  | SafetyBlockedResult
  | {
      ok: true;
      vOut: number;
      currentMa: number;
      pR1Mw: number;
      pR2Mw: number;
      ratio: number;
    } {
  const vGuard = checkSafeVoltage(input.vIn, Boolean(input.ac));
  if (vGuard) return vGuard;
  if (!(input.r1Ohm > 0) || !(input.r2Ohm > 0)) {
    return { ok: false, code: "INVALID_INPUT", message: "Rezystancje R1 i R2 muszą być większe od zera." };
  }
  const totalR = input.r1Ohm + input.r2Ohm;
  const ratio = input.r2Ohm / totalR;
  const vOut = input.vIn * ratio;
  const currentA = input.vIn / totalR;
  const pR1Mw = currentA * currentA * input.r1Ohm * 1000;
  const pR2Mw = currentA * currentA * input.r2Ohm * 1000;
  return {
    ok: true,
    vOut: roundTo(vOut, 4),
    currentMa: roundTo(currentA * 1000, 4),
    pR1Mw: roundTo(pR1Mw, 3),
    pR2Mw: roundTo(pR2Mw, 3),
    ratio: roundTo(ratio, 5),
  };
}

/** Dobiera rezystor ograniczający prąd diody LED. */
export function ledResistor(input: {
  vSupply: number;
  vForward: number;
  currentMa: number;
  ac?: boolean;
}):
  | SafetyBlockedResult
  | {
      ok: true;
      rExactOhm: number;
      rStandardE24Ohm: number;
      actualCurrentMa: number;
      powerMw: number;
      recommendedWattageW: number;
    } {
  const vGuard = checkSafeVoltage(input.vSupply, Boolean(input.ac));
  if (vGuard) return vGuard;
  if (!(input.currentMa > 0) || input.vForward < 0 || input.vSupply <= input.vForward) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      message: "Napięcie zasilania musi być wyższe niż spadek przewodzenia LED przy dodatnim prądzie.",
    };
  }
  const dropV = input.vSupply - input.vForward;
  const currentA = input.currentMa / 1000;
  const rExactOhm = dropV / currentA;
  const rStandard = nearestE24(rExactOhm, true);
  const actualCurrentA = dropV / rStandard;
  const powerMw = actualCurrentA * actualCurrentA * rStandard * 1000;
  const minW = (powerMw / 1000) * 2;
  const wattSteps = [0.125, 0.25, 0.5, 1, 2, 5];
  let recW = 5;
  for (let i = 0; i < wattSteps.length; i++) {
    if (wattSteps[i] >= minW) {
      recW = wattSteps[i];
      break;
    }
  }
  return {
    ok: true,
    rExactOhm: roundTo(rExactOhm, 2),
    rStandardE24Ohm: rStandard,
    actualCurrentMa: roundTo(actualCurrentA * 1000, 2),
    powerMw: roundTo(powerMw, 2),
    recommendedWattageW: recW,
  };
}

/** Oblicza straty przewodzenia i przełączania tranzystora MOSFET w regulatorze PWM DC. */
export function mosfetPwmLosses(input: {
  currentA: number;
  rdsOnMOhm: number;
  freqHz: number;
  dutyCycle?: number;
  vSupply: number;
  tRiseNs?: number;
  tFallNs?: number;
  ambientC?: number;
  rthJaCPerW?: number;
  ac?: boolean;
}):
  | SafetyBlockedResult
  | {
      ok: true;
      pConductionW: number;
      pSwitchingW: number;
      pTotalW: number;
      estimatedTjC: number;
      heatsinkRecommended: boolean;
      warning: string | null;
    } {
  const vGuard = checkSafeVoltage(input.vSupply, Boolean(input.ac));
  if (vGuard) return vGuard;
  if (!(input.currentA >= 0) || !(input.rdsOnMOhm > 0) || !(input.freqHz >= 0)) {
    return { ok: false, code: "INVALID_INPUT", message: "Nieprawidłowe parametry prądu, Rds_on lub częstotliwości." };
  }
  const duty = Math.min(1, Math.max(0.01, input.dutyCycle ?? 1));
  const tRiseS = (input.tRiseNs ?? 60) * 1e-9;
  const tFallS = (input.tFallNs ?? 60) * 1e-9;
  const rdsOhm = input.rdsOnMOhm / 1000;
  const pConductionW = input.currentA * input.currentA * rdsOhm * duty;
  const pSwitchingW = 0.5 * input.vSupply * input.currentA * (tRiseS + tFallS) * input.freqHz;
  const pTotalW = pConductionW + pSwitchingW;
  const amb = input.ambientC ?? 25;
  const rthJa = input.rthJaCPerW ?? 62; // typowe TO-220 bez radiatora
  const estimatedTjC = amb + pTotalW * rthJa;
  const heatsinkRecommended = estimatedTjC > 85 || pTotalW > 1.0;
  const warning =
    estimatedTjC > 135
      ? "Temperatura złącza przekracza bezpieczny margines — wymagany radiator albo MOSFET o niższym Rds_on."
      : null;
  return {
    ok: true,
    pConductionW: roundTo(pConductionW, 4),
    pSwitchingW: roundTo(pSwitchingW, 4),
    pTotalW: roundTo(pTotalW, 4),
    estimatedTjC: roundTo(estimatedTjC, 1),
    heatsinkRecommended,
    warning,
  };
}

/** Wylicza wymaganą maksymalną rezystancję termiczną radiatora Rth_sa [K/W]. */
export function heatsinkRequirement(input: {
  powerW: number;
  tMaxC?: number;
  tAmbientC?: number;
  rthJc?: number;
  rthCs?: number;
}): SafetyBlockedResult | { ok: true; maxRthSa: number; heatsinkNeeded: boolean } {
  if (!(input.powerW > 0)) {
    return { ok: false, code: "INVALID_INPUT", message: "Moc strat musi być dodatnia." };
  }
  const tMax = input.tMaxC ?? 100;
  const tAmb = input.tAmbientC ?? 35;
  const rthJc = input.rthJc ?? 1.5;
  const rthCs = input.rthCs ?? 0.5;
  const maxTotal = (tMax - tAmb) / input.powerW;
  const maxRthSa = maxTotal - rthJc - rthCs;
  return {
    ok: true,
    maxRthSa: roundTo(maxRthSa, 2),
    heatsinkNeeded: input.powerW > 1.2 || maxRthSa < 40,
  };
}

/** Dobiera przekrój przewodu miedzianego DC oraz wartość bezpiecznika zwłocznego/szybkiego. */
export function dcWireAndFuse(input: {
  currentA: number;
  lengthMetersOneWay: number;
  voltageV: number;
  maxDropPercent?: number;
  ac?: boolean;
}):
  | SafetyBlockedResult
  | {
      ok: true;
      recommendedFuseA: number;
      recommendedAwgMm2: number;
      voltageDropV: number;
      voltageDropPercent: number;
    } {
  const vGuard = checkSafeVoltage(input.voltageV, Boolean(input.ac));
  if (vGuard) return vGuard;
  if (!(input.currentA > 0) || !(input.lengthMetersOneWay > 0) || !(input.voltageV > 0)) {
    return { ok: false, code: "INVALID_INPUT", message: "Prąd, długość i napięcie muszą być dodatnie." };
  }
  const maxDropPct = input.maxDropPercent ?? 3;
  const maxDropV = (input.voltageV * maxDropPct) / 100;
  // Oporność właściwa miedzi ~0.0175 Ohm*mm2/m; długość pętli = 2 * length
  const requiredMm2ByDrop = (2 * input.lengthMetersOneWay * input.currentA * 0.0175) / maxDropV;
  const requiredMm2ByAmpacity = input.currentA / 8; // bezpieczne ~8 A/mm2 w wiązce DC
  const minArea = Math.max(requiredMm2ByDrop, requiredMm2ByAmpacity);
  const stdAreas = [0.25, 0.5, 0.75, 1.0, 1.5, 2.5, 4.0, 6.0, 10.0, 16.0];
  let chosen = stdAreas[stdAreas.length - 1];
  for (let i = 0; i < stdAreas.length; i++) {
    if (stdAreas[i] >= minArea) {
      chosen = stdAreas[i];
      break;
    }
  }
  const actualDropV = (2 * input.lengthMetersOneWay * input.currentA * 0.0175) / chosen;
  const actualDropPct = (actualDropV / input.voltageV) * 100;
  const fuseSteps = [0.5, 1, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40];
  const minFuse = input.currentA * 1.25;
  let fuse = fuseSteps[fuseSteps.length - 1];
  for (let i = 0; i < fuseSteps.length; i++) {
    if (fuseSteps[i] >= minFuse) {
      fuse = fuseSteps[i];
      break;
    }
  }
  return {
    ok: true,
    recommendedFuseA: fuse,
    recommendedAwgMm2: chosen,
    voltageDropV: roundTo(actualDropV, 3),
    voltageDropPercent: roundTo(actualDropPct, 2),
  };
}

/** Szacuje zużycie filamentu (g, m), koszt oraz przybliżony czas druku 3D dla PLA/PETG/ABS. */
export function filamentEstimate(input: {
  volumeCm3: number;
  material?: "PLA" | "PETG" | "ABS" | "TPU";
  infillRatio?: number;
  flowMm3PerSec?: number;
  pricePerKgPln?: number;
}): SafetyBlockedResult | {
  ok: true;
  material: string;
  massGrams: number;
  filamentMeters: number;
  estimatedMinutes: number;
  materialCostPln: number;
} {
  if (!(input.volumeCm3 > 0)) {
    return { ok: false, code: "INVALID_INPUT", message: "Objętość modelu w cm3 musi być większa od zera." };
  }
  const mat = input.material || "PETG";
  const densities: Record<string, number> = { PLA: 1.24, PETG: 1.27, ABS: 1.04, TPU: 1.21 };
  const density = densities[mat] || 1.24;
  const infill = Math.min(1, Math.max(0.1, input.infillRatio ?? 0.3));
  // Objętość skuteczna uwzględnia ścianki zewnętrzne (~35% bryły) + wypełnienie reszty
  const effectiveVolumeCm3 = input.volumeCm3 * (0.35 + 0.65 * infill);
  const massGrams = effectiveVolumeCm3 * density;
  // Drut 1.75 mm -> pole przekroju 2.405 mm2 = 0.02405 cm2 => ~2.405 cm3 / 100 cm
  const filamentMeters = effectiveVolumeCm3 / 2.405;
  const flow = Math.max(2, input.flowMm3PerSec ?? 7.5);
  const printMinutes = (effectiveVolumeCm3 * 1000) / (flow * 60) * 1.25; // +25% narzut jałowych przejazdów
  const priceKg = input.pricePerKgPln ?? 75;
  const costPln = (massGrams / 1000) * priceKg;
  return {
    ok: true,
    material: mat,
    massGrams: roundTo(massGrams, 1),
    filamentMeters: roundTo(filamentMeters, 2),
    estimatedMinutes: roundTo(printMinutes, 1),
    materialCostPln: roundTo(costPln, 2),
  };
}
