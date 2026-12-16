/**
 * JARVIS 7.0 — IoT Hub (MQTT / HTTP / WebSocket / USB Serial + Closed-Loop STATE ACK)
 *
 * Bezwzględne zasady bezpieczeństwa i uczciwości:
 * - Closed-Loop STATE ACK: po wysłaniu CMD komenda ma stan WAITING_STATE_ACK;
 *   status CONFIRMED następuje WYŁĄCZNIE po otrzymaniu telemetrii zwrotnej ze stanem docelowym.
 * - Symulator warsztatowy oznacza każde urządzenie i odczyt jawnym znacznikiem SIMULATED.
 * - Zakaz autonomicznego sterowania obwodami 230 V AC.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { invokeAction, type GatewayActionContext } from "./capabilityGateway";

export type IotProtocol = "mqtt" | "http" | "websocket" | "usb-serial";
export type IotDeviceKind = "sensor" | "fan_dc" | "relay_lv" | "psu_12v" | "light";

export interface IotDeviceRecord {
  id: string;
  name: string;
  kind: IotDeviceKind;
  address: string;
  protocol: IotProtocol;
  online: boolean;
  simulated: boolean;
  badge: "SIMULATED" | "PHYSICAL";
  lastTelemetryAt: number;
  state: Record<string, string | number | boolean>;
  safeFallbackState: Record<string, string | number | boolean>;
  maxRuntimeMs: number;
  activatedAt?: number;
  availableCommands: string[];
}

export interface IotEventEntry {
  id: string;
  at: number;
  deviceId: string;
  simulated: boolean;
  badge: "SIMULATED" | "PHYSICAL";
  kind: "TELEMETRY" | "CMD_SENT" | "STATE_ACK" | "ACK_TIMEOUT" | "SAFE_FALLBACK" | "WATCHDOG" | "BLOCKED";
  detail: string;
}

export interface IotCommandOutcome {
  ok: boolean;
  ackStatus: "CONFIRMED" | "ACK_TIMEOUT" | "WAITING_STATE_ACK" | "APPROVAL_REQUIRED" | "BLOCKED";
  deviceId: string;
  simulated: boolean;
  badge: "SIMULATED" | "PHYSICAL";
  message: string;
}

interface PendingAckWaiter {
  deviceId: string;
  expectedKey: string;
  expectedVal: string | number | boolean;
  resolve: (confirmed: boolean) => void;
}

const DEVICES_KEY = "jarvis.iot.devices.v1";
const EVENTS_KEY = "jarvis.iot.events.v1";

let devicesCache: IotDeviceRecord[] = [];
let eventsCache: IotEventEntry[] = [];
let pendingWaiters: PendingAckWaiter[] = [];
const subs = new Set<() => void>();

function notify(): void {
  subs.forEach((cb) => {
    try {
      cb();
    } catch {
      /* ignore */
    }
  });
}

function pushEvent(entry: Omit<IotEventEntry, "id" | "at">): void {
  eventsCache = [
    {
      id: `iot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      at: Date.now(),
      ...entry,
    },
    ...eventsCache,
  ].slice(0, 120);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DEVICES_KEY, JSON.stringify(devicesCache));
      localStorage.setItem(EVENTS_KEY, JSON.stringify(eventsCache));
    }
  } catch {
    /* ignore */
  }
  notify();
}

export function subscribeIotHub(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

export function listIotDevices(): IotDeviceRecord[] {
  return devicesCache.map((d) => ({ ...d, state: { ...d.state } }));
}

export function listIotEvents(): IotEventEntry[] {
  return eventsCache.slice();
}

export function registerIotDevice(dev: Omit<IotDeviceRecord, "badge">): { ok: boolean; error?: string; device?: IotDeviceRecord } {
  if (/230\s*v|mains\s*ac/i.test(`${dev.name} ${dev.address}`)) {
    return {
      ok: false,
      error: "IOT_230V_AUTONOMOUS_BLOCKED: zakaz rejestrowania nieizolowanego sterowania 230 V AC bez zabezpieczeń sprzętowych.",
    };
  }
  const badge: "SIMULATED" | "PHYSICAL" = dev.simulated ? "SIMULATED" : "PHYSICAL";
  const rec: IotDeviceRecord = {
    ...dev,
    badge,
    state: { ...dev.state },
    safeFallbackState: { ...dev.safeFallbackState },
    availableCommands: dev.availableCommands.slice(),
  };
  const idx = devicesCache.findIndex((d) => d.id === rec.id);
  if (idx >= 0) devicesCache[idx] = rec;
  else devicesCache.push(rec);
  notify();
  return { ok: true, device: rec };
}

/**
 * Włącza deterministyczny symulator urządzeń warsztatowych.
 * Każde urządzenie i jego telemetria są jawnie oznaczone badge="SIMULATED".
 */
export function enableWorkshopSimulator(): IotDeviceRecord[] {
  const now = Date.now();
  const sims: Omit<IotDeviceRecord, "badge">[] = [
    {
      id: "sim-bme280-warsztat",
      name: "Czujnik warsztatowy BME280 (SIMULATED)",
      kind: "sensor",
      address: "mqtt://127.0.0.1:1883/workshop/env",
      protocol: "mqtt",
      online: true,
      simulated: true,
      lastTelemetryAt: now,
      state: { temperatureC: 21.4, humidityPct: 44, motion: false },
      safeFallbackState: { temperatureC: 21.4, humidityPct: 44, motion: false },
      maxRuntimeMs: 0,
      availableCommands: ["read_telemetry"],
    },
    {
      id: "sim-wentylator-12v",
      name: "Wyciąg oparów lutowniczych 12V DC (SIMULATED)",
      kind: "fan_dc",
      address: "mqtt://127.0.0.1:1883/workshop/fan12v",
      protocol: "mqtt",
      online: true,
      simulated: true,
      lastTelemetryAt: now,
      state: { power: false, pwmPct: 0, voltageV: 12.1 },
      safeFallbackState: { power: false, pwmPct: 0 },
      maxRuntimeMs: 30 * 60 * 1000,
      availableCommands: ["power:true", "power:false"],
    },
    {
      id: "sim-zasilacz-lab",
      name: "Monitor zasilacza 12V / 5V (SIMULATED)",
      kind: "psu_12v",
      address: "http://127.0.0.1:1880/api/psu",
      protocol: "http",
      online: true,
      simulated: true,
      lastTelemetryAt: now,
      state: { v12: 12.04, v5: 5.02, currentA: 0.85, outputEnabled: false },
      safeFallbackState: { outputEnabled: false },
      maxRuntimeMs: 60 * 60 * 1000,
      availableCommands: ["outputEnabled:true", "outputEnabled:false"],
    },
  ];
  for (let i = 0; i < sims.length; i++) registerIotDevice(sims[i]);
  pushEvent({
    deviceId: "sim-bme280-warsztat",
    simulated: true,
    badge: "SIMULATED",
    kind: "TELEMETRY",
    detail: "Uruchomiono symulator warsztatu [SIMULATED]: 21.4°C, 44% RH, wentylator 12V OFF.",
  });
  return listIotDevices();
}

export function ingestDeviceStateAck(deviceId: string, reportedState: Record<string, string | number | boolean>): boolean {
  const dev = devicesCache.find((d) => d.id === deviceId);
  if (!dev) return false;
  dev.state = { ...dev.state, ...reportedState };
  dev.lastTelemetryAt = Date.now();
  dev.online = true;
  pushEvent({
    deviceId,
    simulated: dev.simulated,
    badge: dev.badge,
    kind: "STATE_ACK",
    detail: `[${dev.badge}] STATE ACK: ${JSON.stringify(reportedState)}`,
  });

  const remaining: PendingAckWaiter[] = [];
  for (let i = 0; i < pendingWaiters.length; i++) {
    const w = pendingWaiters[i];
    if (w.deviceId === deviceId && dev.state[w.expectedKey] === w.expectedVal) {
      w.resolve(true);
    } else {
      remaining.push(w);
    }
  }
  pendingWaiters = remaining;
  return true;
}

export function handleDeviceDisconnect(deviceId: string): boolean {
  const dev = devicesCache.find((d) => d.id === deviceId);
  if (!dev) return false;
  dev.online = false;
  dev.state = { ...dev.state, ...dev.safeFallbackState };
  dev.activatedAt = undefined;
  pushEvent({
    deviceId,
    simulated: dev.simulated,
    badge: dev.badge,
    kind: "SAFE_FALLBACK",
    detail: `[${dev.badge}] Utrata łączności — przejście do stanu bezpiecznego: ${JSON.stringify(dev.safeFallbackState)}`,
  });
  const remaining: PendingAckWaiter[] = [];
  for (let i = 0; i < pendingWaiters.length; i++) {
    const w = pendingWaiters[i];
    if (w.deviceId === deviceId) w.resolve(false);
    else remaining.push(w);
  }
  pendingWaiters = remaining;
  return true;
}

export function checkActuatorWatchdogs(now = Date.now()): string[] {
  const tripped: string[] = [];
  for (let i = 0; i < devicesCache.length; i++) {
    const d = devicesCache[i];
    if (d.maxRuntimeMs > 0 && d.activatedAt && now - d.activatedAt > d.maxRuntimeMs) {
      d.state = { ...d.state, ...d.safeFallbackState };
      d.activatedAt = undefined;
      tripped.push(d.id);
      pushEvent({
        deviceId: d.id,
        simulated: d.simulated,
        badge: d.badge,
        kind: "WATCHDOG",
        detail: `[${d.badge}] Przekroczono maxRuntimeMs (${Math.round(d.maxRuntimeMs / 1000)}s) — bezpieczne wyłączenie.`,
      });
    }
  }
  return tripped;
}

/**
 * Wysyła komendę IoT z bezwzględnym wymogiem Closed-Loop STATE ACK.
 * Nigdy nie zwraca CONFIRMED po samym wysłaniu pakietu CMD!
 */
export async function dispatchIotCommand(
  deviceId: string,
  stateKey: string,
  desiredVal: string | number | boolean,
  opts: {
    ackTimeoutMs?: number;
    ctx?: GatewayActionContext;
    simulateAutoAckDelayMs?: number;
    dropAck?: boolean;
  } = {},
): Promise<IotCommandOutcome> {
  const dev = devicesCache.find((d) => d.id === deviceId);
  if (!dev) {
    return {
      ok: false,
      ackStatus: "BLOCKED",
      deviceId,
      simulated: true,
      badge: "SIMULATED",
      message: `Nie znaleziono urządzenia „${deviceId}”.`,
    };
  }
  if (!dev.online) {
    return {
      ok: false,
      ackStatus: "BLOCKED",
      deviceId,
      simulated: dev.simulated,
      badge: dev.badge,
      message: `[${dev.badge}] Urządzenie „${dev.name}” jest offline — komenda zablokowana.`,
    };
  }

  // Elementy wykonawcze wymagają zgody użytkownika w RiskGuard
  if (dev.kind !== "sensor") {
    const gw = await invokeAction(
      "iot.actuatorCommand",
      { deviceId, stateKey, desiredVal, simulated: dev.simulated },
      opts.ctx || { origin: "ui" },
    );
    if (!gw.ok) {
      pushEvent({
        deviceId,
        simulated: dev.simulated,
        badge: dev.badge,
        kind: "BLOCKED",
        detail: `[${dev.badge}] Zablokowano sterowanie bez zgody (${stateKey}=${String(desiredVal)}).`,
      });
      return {
        ok: false,
        ackStatus: "APPROVAL_REQUIRED",
        deviceId,
        simulated: dev.simulated,
        badge: dev.badge,
        message: `[${dev.badge}] Przełączenie „${dev.name}” wymaga jawnej zgody użytkownika.`,
      };
    }
  }

  pushEvent({
    deviceId,
    simulated: dev.simulated,
    badge: dev.badge,
    kind: "CMD_SENT",
    detail: `[${dev.badge}] Wysłano CMD (${stateKey}=${String(desiredVal)}) — oczekuję na STATE ACK…`,
  });

  const timeoutMs = Math.max(20, opts.ackTimeoutMs ?? 1200);
  const confirmed = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (val: boolean) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const waiter: PendingAckWaiter = {
      deviceId,
      expectedKey: stateKey,
      expectedVal: desiredVal,
      resolve: finish,
    };
    pendingWaiters.push(waiter);

    if (dev.simulated && !opts.dropAck && typeof opts.simulateAutoAckDelayMs === "number") {
      setTimeout(() => {
        ingestDeviceStateAck(deviceId, { [stateKey]: desiredVal });
      }, opts.simulateAutoAckDelayMs);
    }

    setTimeout(() => {
      pendingWaiters = pendingWaiters.filter((w) => w !== waiter);
      finish(false);
    }, timeoutMs);
  });

  if (confirmed) {
    if (desiredVal === true) dev.activatedAt = Date.now();
    else if (desiredVal === false) dev.activatedAt = undefined;
    return {
      ok: true,
      ackStatus: "CONFIRMED",
      deviceId,
      simulated: dev.simulated,
      badge: dev.badge,
      message: `[${dev.badge}] Potwierdzono stan ${stateKey}=${String(desiredVal)} komunikatem zwrotnym STATE ACK.`,
    };
  }

  pushEvent({
    deviceId,
    simulated: dev.simulated,
    badge: dev.badge,
    kind: "ACK_TIMEOUT",
    detail: `[${dev.badge}] Timeout (${timeoutMs} ms): brak potwierdzenia zwrotnego STATE ACK.`,
  });
  return {
    ok: false,
    ackStatus: "ACK_TIMEOUT",
    deviceId,
    simulated: dev.simulated,
    badge: dev.badge,
    message: `[${dev.badge}] Wysłano CMD, ale NIE otrzymano potwierdzenia STATE ACK w ${timeoutMs} ms.`,
  };
}

export function resetIotHubForTests(): void {
  pendingWaiters = [];
  devicesCache = [];
  eventsCache = [];
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(DEVICES_KEY);
      localStorage.removeItem(EVENTS_KEY);
    }
  } catch {
    /* ignore */
  }
  notify();
}
