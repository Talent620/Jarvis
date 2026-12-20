/**
 * JARVIS 7.0 — Kompilator Materii Pełnego Stosu (Voice-to-Hardware Full-Stack Compiler)
 *
 * Jedno polecenie -> kompletna 4-częściowa paczka urządzenia fizycznego:
 *   1. Zwalidowany `TechnicalSceneGraph` + BOM (zero porad 230 V AC!).
 *   2. Gotowy kod C++/Arduino (`.ino`) pod ESP32 z MQTT, STATE ACK i watchdogiem.
 *   3. Domknięta topologicznie obudowa `.STL` pod Anycubic Chiron (watertightAudit).
 *   4. Definicja kafelka `IoT Hub` jawnie oznaczona jako `SIMULATED`.
 *
 * 100% ES2019 safe (brak lookbehind, brak klas Unicode regex, brak replaceAll).
 */
import { validateTechnicalSceneGraph } from "../aether/technicalSceneGraph";
import type { TechnicalSceneGraph, TsgValidationReport } from "../aether/types";
import { filamentEstimate, mosfetPwmLosses } from "./expertCalc";
import { generateWaterproofEnclosureStl, type GeneratedEnclosure } from "./stlGenerator";

export interface HardwareFullStackSpec {
  deviceName: string;
  description?: string;
  supplyVoltageV?: number;
  loadCurrentA?: number;
  pcbWidthMm?: number;
  pcbDepthMm?: number;
  pcbHeightMm?: number;
  tempOnC?: number;
  tempOffC?: number;
  mqttTopicPrefix?: string;
}

export interface BomItem {
  part: string;
  spec: string;
  qty: number;
  safetyNote?: string;
}

export interface HardwareFullStackPackage {
  ok: boolean;
  blockedReason?: string;
  deviceName: string;
  deviceSlug: string;
  tsg: TechnicalSceneGraph;
  tsgValidation: TsgValidationReport;
  bom: BomItem[];
  firmwareIno: string;
  enclosure: GeneratedEnclosure;
  filamentGrams: number;
  estimatedPrintMin: number;
  iotHubTile: {
    id: string;
    name: string;
    protocol: "mqtt";
    status: "SIMULATED";
    topicCmd: string;
    topicStateAck: string;
    telemetryFields: string[];
    maxRuntimeSec: number;
  };
  safetyNotice: string;
}

function toSafeSlug(raw: string): string {
  const s = String(raw || "esp32-controller")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "esp32-controller";
}

function buildEsp32Ino(params: {
  slug: string;
  tempOnC: number;
  tempOffC: number;
  topicPrefix: string;
  supplyVoltageV: number;
  loadCurrentA: number;
}): string {
  return `// === JARVIS 7.0 · Auto-wygenerowany firmware ESP32 (bezpieczne niskie napięcie ${params.supplyVoltageV} V DC) ===
// Protokół: MQTT z obowiązkowym STATE ACK + watchdog czasowy + failsafe po utracie połączenia.
// UWAGA: Przed podłączeniem sprawdź polaryzację, bezpiecznik i diodę flyback (zakaz bezpośredniego 230 V AC!).
#include <WiFi.h>
#include <PubSubClient.h>
#include <esp_task_wdt.h>

const char* WIFI_SSID = "TWOJA_SIEC_WIFI";
const char* WIFI_PASS = "TWOJE_HASLO_WIFI";
const char* MQTT_HOST = "192.168.1.10";
const uint16_t MQTT_PORT = 1883;

const char* TOPIC_CMD = "${params.topicPrefix}/cmd";
const char* TOPIC_ACK = "${params.topicPrefix}/state_ack";
const char* TOPIC_TEL = "${params.topicPrefix}/telemetry";

const int PIN_PWM_OUT = 25;
const int PIN_TEMP_ADC = 34;
const float TEMP_ON_C = ${params.tempOnC.toFixed(1)}f;
const float TEMP_OFF_C = ${params.tempOffC.toFixed(1)}f;
const uint32_t MAX_ACTIVE_MS = 1800000UL; // 30 min max runtime safety limit

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
bool loadActive = false;
uint32_t activeSinceMs = 0;
uint32_t lastTelMs = 0;

void publishStateAck(const char* reason) {
  char buf[180];
  snprintf(buf, sizeof(buf), "{\\"device\\":\\"${params.slug}\\",\\"state\\":\\"%s\\",\\"reason\\":\\"%s\\",\\"mode\\":\\"HARDWARE\\"}", loadActive ? "ON" : "OFF", reason);
  mqtt.publish(TOPIC_ACK, buf, true);
}

void setOutput(bool on, const char* reason) {
  if (on && !loadActive) activeSinceMs = millis();
  loadActive = on;
  digitalWrite(PIN_PWM_OUT, on ? HIGH : LOW);
  publishStateAck(reason);
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  msg.trim();
  if (msg == "ON" || msg == "1") setOutput(true, "mqtt_cmd_on");
  else if (msg == "OFF" || msg == "0") setOutput(false, "mqtt_cmd_off");
  else if (msg == "STATUS") publishStateAck("mqtt_status_poll");
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_PWM_OUT, OUTPUT);
  digitalWrite(PIN_PWM_OUT, LOW); // Stan bezpieczny na starcie
  esp_task_wdt_init(8, true);
  esp_task_wdt_add(NULL);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
}

void loop() {
  esp_task_wdt_reset();
  if (!mqtt.connected()) {
    if (loadActive) setOutput(false, "failsafe_mqtt_lost");
    if (WiFi.status() == WL_CONNECTED && mqtt.connect("${params.slug}")) {
      mqtt.subscribe(TOPIC_CMD);
      publishStateAck("boot_online");
    }
    delay(500);
    return;
  }
  mqtt.loop();
  if (loadActive && (millis() - activeSinceMs > MAX_ACTIVE_MS)) {
    setOutput(false, "safety_max_runtime");
  }
  if (millis() - lastTelMs >= 5000UL) {
    lastTelMs = millis();
    int raw = analogRead(PIN_TEMP_ADC);
    float tempC = 20.0f + (raw / 4095.0f) * 35.0f; // Kalibruj pod swój czujnik NTC/DS18B20
    if (tempC >= TEMP_ON_C && !loadActive) setOutput(true, "hysteresis_temp_high");
    else if (tempC <= TEMP_OFF_C && loadActive) setOutput(false, "hysteresis_temp_low");
    char tel[160];
    snprintf(tel, sizeof(tel), "{\\"tempC\\":%.1f,\\"loadA_nom\\":%.1f,\\"active\\":%s}", tempC, ${params.loadCurrentA.toFixed(1)}f, loadActive ? "true" : "false");
    mqtt.publish(TOPIC_TEL, tel, false);
  }
}
`;
}

export function compileHardwareFullStack(spec: HardwareFullStackSpec): HardwareFullStackPackage {
  const combinedDesc = `${spec.deviceName || ""} ${spec.description || ""}`;
  const isUnsafeAc = /\b(?:230\s*v|220\s*v|sie[ćc]\s+ac|gniazdk\w*\s+230|bezpo[śs]redni\w*\s+230)\b/i.test(combinedDesc);
  const supplyVoltageV = Math.max(3.3, Math.min(48, Number(spec.supplyVoltageV) || 12));
  const loadCurrentA = Math.max(0.2, Math.min(30, Number(spec.loadCurrentA) || 4));
  const tempOnC = Number.isFinite(Number(spec.tempOnC)) ? Number(spec.tempOnC) : 34;
  const tempOffC = Number.isFinite(Number(spec.tempOffC)) ? Number(spec.tempOffC) : Math.max(15, tempOnC - 6);
  const slug = toSafeSlug(spec.deviceName || "esp32-sterownik");
  const topicPrefix = (spec.mqttTopicPrefix || `jarvis/workshop/${slug}`).replace(/\/+$/, "");

  const tsg: TechnicalSceneGraph = {
    id: `tsg_${slug}`,
    title: spec.deviceName || "Sterownik ESP32 DC",
    supplyVoltageV,
    loadCurrentA,
    nodes: [
      {
        id: "psu1",
        kind: "PSU",
        label: `Zasilacz ${supplyVoltageV}V DC`,
        partNumber: `${supplyVoltageV}V/${Math.ceil(loadCurrentA * 1.4)}A DC`,
        pins: [
          { id: "vcc", name: "VCC", role: "power", voltageDomain: supplyVoltageV, maxCurrentA: loadCurrentA * 1.5 },
          { id: "gnd", name: "GND", role: "ground" },
        ],
      },
      {
        id: "q1",
        kind: "MOSFET",
        label: "MOSFET Logic-Level",
        partNumber: "IRLZ44N",
        pins: [
          { id: "g", name: "Gate", role: "gate", maxVoltageV: 16 },
          { id: "d", name: "Drain", role: "drain", maxVoltageV: 55, maxCurrentA: 47 },
          { id: "s", name: "Source", role: "source" },
        ],
        specs: { vgsMaxV: 16, vdsMaxV: 55, idMaxA: 47 },
      },
      {
        id: "d1",
        kind: "DIODE",
        label: "Dioda Flyback Schottky",
        partNumber: "SS54 / 1N5822",
        pins: [
          { id: "a", name: "Anoda", role: "anode" },
          { id: "k", name: "Katoda", role: "cathode" },
        ],
      },
      {
        id: "m1",
        kind: "MOTOR_DC",
        label: "Obciążenie / Wentylator DC",
        isInductiveLoad: true,
        pins: [
          { id: "p", name: "+", role: "power", voltageDomain: supplyVoltageV },
          { id: "m", name: "-", role: "drain" },
        ],
      },
    ],
    edges: [
      { id: "e1", fromNodeId: "psu1", fromPinId: "vcc", toNodeId: "m1", toPinId: "p", netName: "VCC_DC" },
      { id: "e2", fromNodeId: "m1", fromPinId: "m", toNodeId: "q1", toPinId: "d", netName: "LOAD_SW" },
      { id: "e3", fromNodeId: "q1", fromPinId: "s", toNodeId: "psu1", toPinId: "gnd", netName: "GND" },
      { id: "e4", fromNodeId: "d1", fromPinId: "a", toNodeId: "q1", toPinId: "d", netName: "FLYBACK_A" },
      { id: "e5", fromNodeId: "d1", fromPinId: "k", toNodeId: "psu1", toPinId: "vcc", netName: "VCC_DC" },
    ],
  };

  const tsgValidation = validateTechnicalSceneGraph(tsg);
  const losses = mosfetPwmLosses({
    vSupply: supplyVoltageV,
    currentA: loadCurrentA,
    rdsOnMOhm: 22,
    freqHz: 20000,
    dutyCycle: 0.9,
  });

  const enclosure = generateWaterproofEnclosureStl({
    name: `${slug}-chiron`,
    pcbWidthMm: Number(spec.pcbWidthMm) || 64,
    pcbDepthMm: Number(spec.pcbDepthMm) || 44,
    pcbHeightMm: Number(spec.pcbHeightMm) || 24,
    standoffs: true,
    mountingEars: true,
    includeLid: true,
    gasketGroove: true,
  });

  const fil = filamentEstimate({
    volumeCm3: enclosure.estimatedVolumeCm3,
    material: "PETG",
  });
  const filamentGrams = fil.ok ? Math.round(fil.massGrams * 10) / 10 : Math.round(enclosure.estimatedVolumeCm3 * 1.27);
  const estimatedPrintMin = Math.max(25, Math.round(enclosure.estimatedVolumeCm3 * 1.9));

  const bom: BomItem[] = [
    { part: "ESP32 DevKit v1", spec: "3.3 V Wi-Fi/BLE, ADC + PWM", qty: 1 },
    { part: "IRLZ44N (lub AOD4184)", spec: `MOSFET logic-level, Vds 55 V${losses.ok && losses.heatsinkRecommended ? " + radiator TO-220!" : ""}`, qty: 1 },
    { part: "Dioda Schottky SS54 / 1N5822", spec: "Ochrona flyback obciążenia indukcyjnego", qty: 1 },
    { part: "Rezystory 220 Ω + 10 kΩ", spec: "Bramka Gate (ograniczenie prądu + pull-down)", qty: 2 },
    { part: `Bezpiecznik topikowy ${Math.ceil(loadCurrentA * 1.5)} A`, spec: "Ochrona zwarciowa na szynie +DC", qty: 1, safetyNote: "Obowiązkowy przy pracy ciągłej" },
    { part: "Przetwornica step-down MP1584 / LM2596", spec: `${supplyVoltageV} V -> 5 V dla ESP32`, qty: 1 },
    { part: "Czujnik temperatury DS18B20 lub NTC 10k", spec: `Histereza ${tempOffC}–${tempOnC}°C`, qty: 1 },
  ];

  const safetyNotice = isUnsafeAc
    ? "BEZPIECZEŃSTWO: Zablokowano bezpośrednie łączenie z siecią 230 V AC — projekt wygenerowano wyłącznie dla bezpiecznego obwodu niskonapięciowego DC (do 48 V)."
    : "Projekt inżynieryjny wymaga weryfikacji pomiarowej (multimetr/test obciążenia) przed stałym podłączeniem w warsztacie. Obwody 230 V AC wykluczone.";

  return {
    ok: !isUnsafeAc,
    blockedReason: isUnsafeAc ? "HIGH_VOLTAGE_AC_BLOCKED" : undefined,
    deviceName: spec.deviceName || "Sterownik ESP32 DC",
    deviceSlug: slug,
    tsg,
    tsgValidation,
    bom,
    firmwareIno: buildEsp32Ino({
      slug,
      tempOnC,
      tempOffC,
      topicPrefix,
      supplyVoltageV,
      loadCurrentA,
    }),
    enclosure,
    filamentGrams,
    estimatedPrintMin,
    iotHubTile: {
      id: `iot_${slug}`,
      name: spec.deviceName || "Sterownik ESP32 DC",
      protocol: "mqtt",
      status: "SIMULATED",
      topicCmd: `${topicPrefix}/cmd`,
      topicStateAck: `${topicPrefix}/state_ack`,
      telemetryFields: ["tempC", "loadA_nom", "active"],
      maxRuntimeSec: 1800,
    },
    safetyNotice,
  };
}
