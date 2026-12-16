// @vitest-environment jsdom
/**
 * JARVIS 7.0 (Etap P5) — Testy IoT Hub (MQTT/HTTP/Serial + Closed-Loop STATE ACK + SIMULATED)
 * oraz 3D Printing Manager (Anycubic Chiron / Marlin + G-code Analyzer + RiskGuard).
 */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { describe, it, expect, beforeEach } from "vitest";
import {
  checkActuatorWatchdogs,
  dispatchIotCommand,
  enableWorkshopSimulator,
  handleDeviceDisconnect,
  ingestDeviceStateAck,
  listIotDevices,
  listIotEvents,
  registerIotDevice,
  resetIotHubForTests,
} from "../src/lib/iotHub";
import {
  ANYCUBIC_CHIRON_PROFILE,
  MATERIAL_CATALOG,
  analyzeGcode,
  getPrinterConnectionStatus,
  isMotionOrHeatGcode,
  listPrintJobs,
  queuePrintJob,
  resetPrinter3dForTests,
  sendPrinterGcodeCommand,
  setPrinterConnectionForTests,
} from "../src/lib/printer3dManager";
import IotAndPrintWorkspace from "../src/components/IotAndPrintWorkspace";

describe("IoT Hub — Symulator SIMULATED, Closed-Loop STATE ACK i bezpieczeństwo", () => {
  beforeEach(() => {
    localStorage.clear();
    resetIotHubForTests();
  });

  it("1. Symulator warsztatowy oznacza wszystkie urządzenia i zdarzenia jawnym znacznikiem SIMULATED", () => {
    const devs = enableWorkshopSimulator();
    expect(devs.length).toBeGreaterThanOrEqual(3);
    devs.forEach((d) => {
      expect(d.simulated).toBe(true);
      expect(d.badge).toBe("SIMULATED");
    });
    const events = listIotEvents();
    expect(events[0].badge).toBe("SIMULATED");
    expect(events[0].simulated).toBe(true);
  });

  it("2. Rejestr blokuje próbę autonomicznego podłączenia nieizolowanego sterowania 230 V AC", () => {
    const blocked = registerIotDevice({
      id: "bad-mains",
      name: "Przekaźnik grzałki 230V AC",
      kind: "relay_lv",
      address: "mqtt://127.0.0.1/mains/230v",
      protocol: "mqtt",
      online: true,
      simulated: false,
      lastTelemetryAt: Date.now(),
      state: { power: false },
      safeFallbackState: { power: false },
      maxRuntimeMs: 60000,
      availableCommands: ["power:true"],
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain("IOT_230V_AUTONOMOUS_BLOCKED");
  });

  it("3. Sterowanie elementem wykonawczym bez userApproved zostaje zatrzymane przez RiskGuard", async () => {
    enableWorkshopSimulator();
    const res = await dispatchIotCommand("sim-wentylator-12v", "power", true, {
      ctx: { origin: "voice", approved: false },
    });
    expect(res.ok).toBe(false);
    expect(res.ackStatus).toBe("APPROVAL_REQUIRED");
    expect(listIotEvents().some((e) => e.kind === "BLOCKED")).toBe(true);
  });

  it("4. Closed-Loop STATE ACK: po zatwierdzeniu i odesłaniu telemetrii zwrotnej zwraca CONFIRMED", async () => {
    enableWorkshopSimulator();
    const res = await dispatchIotCommand("sim-wentylator-12v", "power", true, {
      ctx: { origin: "ui", approved: true },
      simulateAutoAckDelayMs: 15,
      ackTimeoutMs: 400,
    });
    expect(res.ok).toBe(true);
    expect(res.ackStatus).toBe("CONFIRMED");
    expect(res.badge).toBe("SIMULATED");
    const events = listIotEvents();
    expect(events.some((e) => e.kind === "CMD_SENT")).toBe(true);
    expect(events.some((e) => e.kind === "STATE_ACK")).toBe(true);
  });

  it("5. Closed-Loop STATE ACK: przy braku odpowiedzi zwrotnej (dropAck) zwraca ACK_TIMEOUT zamiast fałszywego sukcesu", async () => {
    enableWorkshopSimulator();
    const res = await dispatchIotCommand("sim-wentylator-12v", "power", true, {
      ctx: { origin: "ui", approved: true },
      dropAck: true,
      ackTimeoutMs: 40,
    });
    expect(res.ok).toBe(false);
    expect(res.ackStatus).toBe("ACK_TIMEOUT");
    const fan = listIotDevices().find((d) => d.id === "sim-wentylator-12v");
    expect(fan?.state.power).toBe(false);
  });

  it("6. Rozłączenie urządzenia natychmiast przełącza stan na safeFallbackState i zrywa oczekiwanie ACK", async () => {
    enableWorkshopSimulator();
    ingestDeviceStateAck("sim-wentylator-12v", { power: true, pwmPct: 80 });
    expect(handleDeviceDisconnect("sim-wentylator-12v")).toBe(true);
    const fan = listIotDevices().find((d) => d.id === "sim-wentylator-12v");
    expect(fan?.online).toBe(false);
    expect(fan?.state.power).toBe(false);
    expect(fan?.state.pwmPct).toBe(0);
    expect(listIotEvents().some((e) => e.kind === "SAFE_FALLBACK")).toBe(true);

    const blockedOffline = await dispatchIotCommand("sim-wentylator-12v", "power", true, {
      ctx: { origin: "ui", approved: true },
    });
    expect(blockedOffline.ok).toBe(false);
    expect(blockedOffline.ackStatus).toBe("BLOCKED");
  });

  it("7. Watchdog wyłącza element wykonawczy po przekroczeniu maxRuntimeMs", async () => {
    enableWorkshopSimulator();
    await dispatchIotCommand("sim-wentylator-12v", "power", true, {
      ctx: { origin: "ui", approved: true },
      simulateAutoAckDelayMs: 5,
    });
    const fanBefore = listIotDevices().find((d) => d.id === "sim-wentylator-12v");
    expect(fanBefore?.state.power).toBe(true);

    const tripped = checkActuatorWatchdogs(Date.now() + 45 * 60 * 1000);
    expect(tripped).toContain("sim-wentylator-12v");
    const fanAfter = listIotDevices().find((d) => d.id === "sim-wentylator-12v");
    expect(fanAfter?.state.power).toBe(false);
    expect(listIotEvents().some((e) => e.kind === "WATCHDOG")).toBe(true);
  });
});

describe("3D Printing Manager — Anycubic Chiron, Analizator G-code i Bramki RiskGuard", () => {
  beforeEach(() => {
    localStorage.clear();
    resetPrinter3dForTests();
  });

  it("8. Profil Anycubic Chiron ma poprawne pole robocze 400x400x450 mm i diagnostykę 24V/5V", () => {
    expect(ANYCUBIC_CHIRON_PROFILE.bedWidthMm).toBe(400);
    expect(ANYCUBIC_CHIRON_PROFILE.bedDepthMm).toBe(400);
    expect(ANYCUBIC_CHIRON_PROFILE.maxHeightMm).toBe(450);
    expect(ANYCUBIC_CHIRON_PROFILE.psuRails.some((r) => r.indexOf("24V") >= 0)).toBe(true);
    expect(MATERIAL_CATALOG.some((m) => m.id === "PETG")).toBe(true);
  });

  it("9. Analizator .gcode poprawnie liczy warstwy, mm i gramy filamentu oraz czas bezpiecznego wydruku PLA", () => {
    const gcode = [
      ";LAYER:0",
      "M140 S60",
      "M104 S205",
      "G28",
      "G1 X20 Y20 Z0.2 F1800",
      "G1 X120 Y20 E15.0 F1800",
      ";LAYER:1",
      "G1 Z0.4 F600",
      "G1 X120 Y120 E30.0 F1800",
      "M104 S0",
      "M140 S0",
    ].join("\n");
    const res = analyzeGcode(gcode, "PLA");
    expect(res.layerCount).toBe(2);
    expect(res.filamentMm).toBeCloseTo(30, 1);
    expect(res.filamentGrams).toBeGreaterThan(0);
    expect(res.maxNozzleTempC).toBe(205);
    expect(res.maxBedTempC).toBe(60);
    expect(res.exceedsChironBed).toBe(false);
    expect(res.safeToQueue).toBe(true);
  });

  it("10. Analizator wykrywa ryzykowne komendy: M302, temp >260°C, wyjście poza stół 400x400 oraz ekstruzję przed G28", () => {
    const risky = [
      "M302 S0",
      "M109 S275",
      "G1 X430 Y10 E5.0 F1200",
    ].join("\n");
    const res = analyzeGcode(risky, "PETG");
    expect(res.safeToQueue).toBe(false);
    expect(res.exceedsChironBed).toBe(true);
    expect(res.riskWarnings.some((w) => w.indexOf("M302") >= 0)).toBe(true);
    expect(res.riskWarnings.some((w) => w.indexOf("275") >= 0)).toBe(true);
    expect(res.riskWarnings.some((w) => w.indexOf("G28") >= 0)).toBe(true);
  });

  it("11. Rozpoznaje komendy ruchu osi (G0/G1/G28) i grzania (M104/M109/M140/M190)", () => {
    expect(isMotionOrHeatGcode("G28")).toBe(true);
    expect(isMotionOrHeatGcode("G1 X50 Y50")).toBe(true);
    expect(isMotionOrHeatGcode("M104 S200")).toBe(true);
    expect(isMotionOrHeatGcode("M190 S65")).toBe(true);
    expect(isMotionOrHeatGcode("M105")).toBe(false); // odczyt temperatur
  });

  it("12. sendPrinterGcodeCommand twardo blokuje ruch osi i grzałek bez zgody użytkownika", async () => {
    const blockedHome = await sendPrinterGcodeCommand("G28", { origin: "voice", approved: false });
    expect(blockedHome.ok).toBe(false);
    expect(blockedHome.status).toBe("APPROVAL_REQUIRED");

    const blockedHeat = await sendPrinterGcodeCommand("M109 S210", { origin: "chat", approved: false });
    expect(blockedHeat.ok).toBe(false);
    expect(blockedHeat.status).toBe("APPROVAL_REQUIRED");

    // Po zatwierdzeniu i braku fizycznego sprzętu raportuje PRINTER_OFFLINE (nie udaje fizycznej drukarki!)
    const offlineAck = await sendPrinterGcodeCommand("G28", { origin: "ui", approved: true });
    expect(offlineAck.ok).toBe(false);
    expect(offlineAck.status).toBe("PRINTER_OFFLINE");

    // Gdy testowy mock połączenia jest aktywny i approved=true -> EXECUTED
    setPrinterConnectionForTests({
      connected: true,
      transport: "usb-serial",
      endpoint: "/dev/ttyUSB0",
      hotendC: 25,
      bedC: 24,
      note: "Testowy mock portu",
    });
    expect(getPrinterConnectionStatus().connected).toBe(true);
    const execOk = await sendPrinterGcodeCommand("G28", { origin: "ui", approved: true });
    expect(execOk.ok).toBe(true);
    expect(execOk.status).toBe("EXECUTED");
  });

  it("13. Kolejka wydruków zapisuje zadanie wraz z analizą G-code", () => {
    const job = queuePrintJob("uchwyt_wentylatora.gcode", "G28\nG1 X50 Y50 E12 F1200", "PETG");
    expect(job.material).toBe("PETG");
    expect(listPrintJobs()[0].fileName).toBe("uchwyt_wentylatora.gcode");
  });

  it("14. IotAndPrintWorkspace renderuje symulator SIMULATED i zakładkę Anycubic Chiron w WorkspaceLayout", () => {
    Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    flushSync(() => {
      root.render(createElement(IotAndPrintWorkspace, { onClose: () => {} }));
    });
    expect(host.querySelector('[data-module-id="iotHub"]')).toBeTruthy();
    expect(host.textContent).toContain("IoT Hub & 3D Printing Manager");

    const findBtn = (re: RegExp) =>
      Array.from(host.querySelectorAll("button")).find((b) => re.test(b.textContent || ""));

    const simBtn = findBtn(/Uruchom Symulator Warsztatu/i);
    expect(simBtn).toBeTruthy();
    flushSync(() => simBtn?.click());
    expect(host.textContent).toContain("SIMULATED");

    const printBtn = findBtn(/Druk 3D/i);
    expect(printBtn).toBeTruthy();
    flushSync(() => printBtn?.click());
    expect(host.textContent).toContain("Anycubic Chiron");
    expect(host.textContent).toContain("Bramka zgód ruchu G0/G1/G28");

    flushSync(() => root.unmount());
    host.remove();
  });

  it("15. Komenda M105 (odczyt temperatur) nie wymaga zgody, lecz zgłasza PRINTER_OFFLINE bez sprzętu", async () => {
    const res = await sendPrinterGcodeCommand("M105", { origin: "voice", approved: false });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("PRINTER_OFFLINE");
  });

  it("16. sendPrinterGcodeCommand odrzuca pustą komendę G-code statusem EMPTY", async () => {
    const res = await sendPrinterGcodeCommand("   ", { origin: "ui", approved: true });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("EMPTY");
  });

  it("17. Analizator G-code wykrywa przekroczenie wysokości maxHeightMm (450 mm) dla Anycubic Chiron", () => {
    const gcode = "G28\nG1 X50 Y50 Z460 F600\nG1 X60 Y50 E10 F1200";
    const res = analyzeGcode(gcode, "PLA");
    expect(res.exceedsChironBed).toBe(true);
    expect(res.safeToQueue).toBe(false);
  });

  it("18. dispatchIotCommand dla nieistniejącego urządzenia zwraca status BLOCKED", async () => {
    const res = await dispatchIotCommand("nieistniejace-id", "power", true, { ctx: { origin: "ui", approved: true } });
    expect(res.ok).toBe(false);
    expect(res.ackStatus).toBe("BLOCKED");
  });
});
