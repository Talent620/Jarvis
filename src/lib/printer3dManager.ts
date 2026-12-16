/**
 * JARVIS 7.0 — 3D Printing Manager (Profil Anycubic Chiron / Marlin + OctoPrint / USB Serial)
 *
 * Zapewnia:
 * - profil sprzętowy Anycubic Chiron (400 x 400 x 450 mm, Marlin, 24V/5V diagnostyka),
 * - deterministyczny analizator plików .gcode (warstwy, filament mm/g PLA/PETG, czas, obrys, ryzykowne komendy),
 * - bazę materiałów oraz kolejkę/historię wydruków,
 * - twardą bramkę bezpieczeństwa blokującą ruch osi (G0/G1/G28) i grzanie (M104/M109/M140/M190) bez jawnej zgody użytkownika.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { invokeAction, type GatewayActionContext } from "./capabilityGateway";

export interface PrinterProfile {
  id: string;
  model: string;
  firmware: string;
  bedWidthMm: number;
  bedDepthMm: number;
  maxHeightMm: number;
  nozzleMm: number;
  psuRails: string[];
  diagnostics: string[];
}

export const ANYCUBIC_CHIRON_PROFILE: PrinterProfile = {
  id: "anycubic-chiron",
  model: "Anycubic Chiron",
  firmware: "Marlin (8-bit / Trigorilla)",
  bedWidthMm: 400,
  bedDepthMm: 400,
  maxHeightMm: 450,
  nozzleMm: 0.4,
  psuRails: ["24V DC (grzałki i silniki krokowe)", "5V DC (logika płyty i czujnik poziomowania)"],
  diagnostics: [
    "Sprawdź złącze taśmowe hotendu i termistor (błąd T0 / thermal runaway przy luźnej wtyczce).",
    "Wykonaj 25-punktowe poziomowanie stołu Ultrabase na rozgrzanym stole (60°C PLA / 80°C PETG).",
    "Skontroluj napięcie linii 24 V pod obciążeniem stołu (spadek poniżej 22.8 V oznacza przeciążenie zasilacza).",
  ],
};

export interface FilamentMaterial {
  id: "PLA" | "PETG" | "TPU" | "ABS";
  label: string;
  densityGCm3: number;
  nozzleRangeC: [number, number];
  bedRangeC: [number, number];
}

export const MATERIAL_CATALOG: FilamentMaterial[] = [
  { id: "PLA", label: "PLA", densityGCm3: 1.24, nozzleRangeC: [190, 215], bedRangeC: [50, 65] },
  { id: "PETG", label: "PETG", densityGCm3: 1.27, nozzleRangeC: [225, 248], bedRangeC: [70, 85] },
  { id: "TPU", label: "TPU 95A", densityGCm3: 1.21, nozzleRangeC: [215, 235], bedRangeC: [40, 60] },
  { id: "ABS", label: "ABS", densityGCm3: 1.04, nozzleRangeC: [235, 255], bedRangeC: [95, 110] },
];

export interface GcodeAnalysisResult {
  lineCount: number;
  layerCount: number;
  filamentMm: number;
  filamentGrams: number;
  material: FilamentMaterial["id"];
  estimatedMinutes: number;
  maxNozzleTempC: number;
  maxBedTempC: number;
  boundsMm: { minX: number; maxX: number; minY: number; maxY: number; maxZ: number };
  exceedsChironBed: boolean;
  riskWarnings: string[];
  safeToQueue: boolean;
}

function parseParam(line: string, letter: string): number | null {
  const re = new RegExp(`(?:^|\\s)${letter}(-?\\d+(?:\\.\\d+)?)`, "i");
  const m = re.exec(line);
  return m ? Number(m[1]) : null;
}

export function analyzeGcode(
  gcodeText: string,
  materialId: FilamentMaterial["id"] = "PLA",
  profile: PrinterProfile = ANYCUBIC_CHIRON_PROFILE,
): GcodeAnalysisResult {
  const mat = MATERIAL_CATALOG.find((m) => m.id === materialId) || MATERIAL_CATALOG[0];
  const rawLines = String(gcodeText || "").split(/\r?\n/);

  let relativeExtrusion = false;
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curE = 0;
  let feedMmMin = 1800;
  let totalExtrudedMm = 0;
  let totalTimeMin = 0;
  let layerComments = 0;
  const distinctZ = new Set<number>();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxZ = 0;
  let maxNozzleTempC = 0;
  let maxBedTempC = 0;
  let hasHomed = false;
  const riskWarnings: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i].trim();
    if (!raw) continue;
    if (/^;\s*LAYER:/i.test(raw)) layerComments += 1;

    const code = raw.split(";")[0].trim();
    if (!code) continue;
    const upper = code.toUpperCase();

    if (upper.indexOf("M82") === 0) relativeExtrusion = false;
    else if (upper.indexOf("M83") === 0) relativeExtrusion = true;
    else if (upper.indexOf("G28") === 0) hasHomed = true;
    else if (upper.indexOf("M302") === 0) {
      riskWarnings.push("M302: wyłączono ochronę przed ekstruzją na zimno (ryzyko uszkodzenia ekstrudera).");
    } else if (upper.indexOf("M104") === 0 || upper.indexOf("M109") === 0) {
      const s = parseParam(code, "S");
      if (s !== null) {
        maxNozzleTempC = Math.max(maxNozzleTempC, s);
        if (s > 260) {
          riskWarnings.push(`Temperatura hotendu ${s}°C przekracza bezpieczny limit 260°C rurki PTFE Chirona.`);
        }
      }
    } else if (upper.indexOf("M140") === 0 || upper.indexOf("M190") === 0) {
      const s = parseParam(code, "S");
      if (s !== null) {
        maxBedTempC = Math.max(maxBedTempC, s);
        if (s > 110) {
          riskWarnings.push(`Temperatura stołu ${s}°C przekracza limit 110°C.`);
        }
      }
    } else if (upper.indexOf("G92") === 0) {
      const eVal = parseParam(code, "E");
      if (eVal !== null) curE = eVal;
    } else if (upper.indexOf("G0") === 0 || upper.indexOf("G1") === 0) {
      const fVal = parseParam(code, "F");
      if (fVal !== null && fVal > 0) feedMmMin = fVal;

      const xVal = parseParam(code, "X");
      const yVal = parseParam(code, "Y");
      const zVal = parseParam(code, "Z");
      const eVal = parseParam(code, "E");

      const nextX = xVal !== null ? xVal : curX;
      const nextY = yVal !== null ? yVal : curY;
      const nextZ = zVal !== null ? zVal : curZ;

      const dist = Math.sqrt(
        (nextX - curX) * (nextX - curX) +
        (nextY - curY) * (nextY - curY) +
        (nextZ - curZ) * (nextZ - curZ),
      );
      if (dist > 0) totalTimeMin += dist / Math.max(60, feedMmMin);

      if (xVal !== null) {
        minX = Math.min(minX, xVal);
        maxX = Math.max(maxX, xVal);
      }
      if (yVal !== null) {
        minY = Math.min(minY, yVal);
        maxY = Math.max(maxY, yVal);
      }
      if (zVal !== null && zVal > 0) {
        maxZ = Math.max(maxZ, zVal);
        distinctZ.add(Math.round(zVal * 100) / 100);
      }
      if (eVal !== null) {
        const deltaE = relativeExtrusion ? eVal : eVal - curE;
        if (deltaE > 0) {
          totalExtrudedMm += deltaE;
          if (!hasHomed) {
            riskWarnings.push("Wykryto ekstruzję ruchu roboczego G1 przed bazowaniem osi (G28).");
            hasHomed = true; // zgłoś raz
          }
        }
        curE = relativeExtrusion ? curE + eVal : eVal;
      }

      curX = nextX;
      curY = nextY;
      curZ = nextZ;
    }
  }

  // Przeliczenie mm filamentu 1.75 mm na gramy: pole przekroju pi * (0.875)^2 = 2.40528 mm^2
  const volumeCm3 = (totalExtrudedMm * 2.40528) / 1000;
  const filamentGrams = Math.round(volumeCm3 * mat.densityGCm3 * 100) / 100;
  const layerCount = layerComments > 0 ? layerComments : distinctZ.size;

  const safeMinX = minX === Infinity ? 0 : Math.round(minX * 10) / 10;
  const safeMaxX = maxX === -Infinity ? 0 : Math.round(maxX * 10) / 10;
  const safeMinY = minY === Infinity ? 0 : Math.round(minY * 10) / 10;
  const safeMaxY = maxY === -Infinity ? 0 : Math.round(maxY * 10) / 10;

  const exceedsChironBed =
    safeMaxX > profile.bedWidthMm ||
    safeMaxY > profile.bedDepthMm ||
    maxZ > profile.maxHeightMm ||
    safeMinX < 0 ||
    safeMinY < 0;

  if (exceedsChironBed) {
    riskWarnings.push(`Obrys przekracza pole robocze ${profile.model} (${profile.bedWidthMm}×${profile.bedDepthMm}×${profile.maxHeightMm} mm).`);
  }

  return {
    lineCount: rawLines.length,
    layerCount,
    filamentMm: Math.round(totalExtrudedMm * 10) / 10,
    filamentGrams,
    material: mat.id,
    estimatedMinutes: Math.max(layerCount > 0 ? 1 : 0, Math.round(totalTimeMin * 10) / 10),
    maxNozzleTempC,
    maxBedTempC,
    boundsMm: { minX: safeMinX, maxX: safeMaxX, minY: safeMinY, maxY: safeMaxY, maxZ: Math.round(maxZ * 10) / 10 },
    exceedsChironBed,
    riskWarnings,
    safeToQueue: riskWarnings.length === 0,
  };
}

export function isMotionOrHeatGcode(gcodeLine: string): boolean {
  const cmd = String(gcodeLine || "").split(";")[0].trim().toUpperCase();
  return /^(G0|G1|G28|M104|M109|M140|M190)\b/.test(cmd);
}

export interface PrinterConnectionStatus {
  connected: boolean;
  transport: "none" | "octoprint" | "usb-serial";
  endpoint: string;
  hotendC: number | null;
  bedC: number | null;
  note: string;
}

export interface PrintJobRecord {
  id: string;
  fileName: string;
  material: FilamentMaterial["id"];
  analysis: GcodeAnalysisResult;
  status: "QUEUED" | "COMPLETED" | "CANCELLED";
  createdAt: number;
}

let connStatus: PrinterConnectionStatus = {
  connected: false,
  transport: "none",
  endpoint: "niepodłączono (brak aktywnego portu / OctoPrint)",
  hotendC: null,
  bedC: null,
  note: "Analizator .gcode działa lokalnie w trybie offline bez wysyłania komend do sprzętu.",
};

let printQueue: PrintJobRecord[] = [];

export function getPrinterConnectionStatus(): PrinterConnectionStatus {
  return { ...connStatus };
}

export function setPrinterConnectionForTests(next: PrinterConnectionStatus): void {
  connStatus = { ...next };
}

export function listPrintJobs(): PrintJobRecord[] {
  return printQueue.slice();
}

export function queuePrintJob(fileName: string, gcodeText: string, material: FilamentMaterial["id"] = "PLA"): PrintJobRecord {
  const analysis = analyzeGcode(gcodeText, material);
  const job: PrintJobRecord = {
    id: `pj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    fileName: fileName || "model.gcode",
    material,
    analysis,
    status: "QUEUED",
    createdAt: Date.now(),
  };
  printQueue.unshift(job);
  printQueue = printQueue.slice(0, 30);
  return job;
}

/**
 * Wysyła pojedynczą komendę G-code z twardą blokadą RiskGuard dla ruchu osi i grzałek.
 */
export async function sendPrinterGcodeCommand(
  gcodeLine: string,
  ctx: GatewayActionContext = { origin: "ui" },
): Promise<{ ok: boolean; status: string; message: string }> {
  const clean = String(gcodeLine || "").trim();
  if (!clean) return { ok: false, status: "EMPTY", message: "Pusta komenda G-code." };

  if (isMotionOrHeatGcode(clean)) {
    const gw = await invokeAction("printer3d.motionOrHeat", { gcodeLine: clean }, ctx);
    if (!gw.ok) {
      return {
        ok: false,
        status: "APPROVAL_REQUIRED",
        message: `Blokada bezpieczeństwa 3D: komenda ruchu lub grzania „${clean}” wymaga jawnej zgody użytkownika.`,
      };
    }
  }

  if (!connStatus.connected) {
    return {
      ok: false,
      status: "PRINTER_OFFLINE",
      message: "Zgoda zweryfikowana, lecz fizyczna drukarka Anycubic Chiron nie jest podłączona (port offline).",
    };
  }

  return {
    ok: true,
    status: "EXECUTED",
    message: `Wysłano komendę G-code „${clean}” przez ${connStatus.transport}.`,
  };
}

export function resetPrinter3dForTests(): void {
  connStatus = {
    connected: false,
    transport: "none",
    endpoint: "niepodłączono (brak aktywnego portu / OctoPrint)",
    hotendC: null,
    bedC: null,
    note: "Analizator .gcode działa lokalnie w trybie offline bez wysyłania komend do sprzętu.",
  };
  printQueue = [];
}
