/**
 * JARVIS Portable Omni-Owner Edition — Staged Host Assimilation (Etap P7).
 *
 * Dwuetapowa asymilacja maszyny gospodarza bez przeciekania danych między hostami:
 * 1. FAST START (< 150 ms): CPU, AVX2, RAM, OS, typ FS nośnika USB.
 * 2. BACKGROUND DISCOVERY: narzędzia CLI, PipeWire, GPU, Ollama (krótki timeout), porty szeregowe.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicWriteFileSync, computeHostId } from "../core/paths.mjs";
import { detectFsType } from "../core/sqliteQueue.mjs";
import { probeHostIntegrations } from "../operator/universalOperator.mjs";

function sanitizeHostId(hostId) {
  const clean = String(hostId || "").replace(/[^a-zA-Z0-9._-]+/g, "");
  return clean || computeHostId();
}

function readCpuFeatures() {
  let modelName = os.cpus()[0]?.model || "unknown";
  let hasAvx2 = false;
  try {
    const info = fs.readFileSync("/proc/cpuinfo", "utf8");
    const mLine = info.split("\n").find((l) => l.startsWith("model name"));
    if (mLine && mLine.includes(":")) modelName = mLine.split(":").slice(1).join(":").trim();
    const flagsLine = info.split("\n").find((l) => l.startsWith("flags"));
    if (flagsLine) {
      const flags = flagsLine.split(":").slice(1).join(" ").trim().split(/\s+/);
      hasAvx2 = flags.includes("avx2");
    }
  } catch {
    // Na nie-Linuksie zostawiamy bezpieczny fallback z os.cpus()
  }
  return {
    model: modelName,
    cores: os.cpus().length || 1,
    arch: os.arch(),
    hasAvx2,
  };
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Etap 1: Błyskawiczna asymilacja startowa (< 150 ms). Zapisuje wyłącznie w `cache/hosts/<hostId>/`. */
export function runFastStartAssimilation({ root, hostId, hostnameOverride } = {}) {
  const t0 = performance.now();
  const cleanHostId = sanitizeHostId(hostId);
  const hostDir = path.join(root, "cache", "hosts", cleanHostId);
  fs.mkdirSync(hostDir, { recursive: true });

  const cpu = readCpuFeatures();
  const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
  const fsType = detectFsType(root);

  const profile = {
    hostId: cleanHostId,
    hostname: String(hostnameOverride || os.hostname()),
    platform: os.platform(),
    release: os.release(),
    cpu,
    ramMb: { total: totalRamMb, free: freeRamMb },
    portableFsType: fsType,
    fastStartMs: Number((performance.now() - t0).toFixed(2)),
    assimilatedAt: new Date().toISOString(),
  };

  atomicWriteFileSync(path.join(hostDir, "host-profile.json"), JSON.stringify(profile, null, 2));
  return profile;
}

async function probeOllamaShort(timeoutMs = 700) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch("http://127.0.0.1:11434/api/tags", { signal: ac.signal });
    if (!res.ok) return { status: "UNAVAILABLE", httpStatus: res.status, models: [] };
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name) : [];
    return {
      status: models.length > 0 ? "CONNECTED" : "NEEDS_CONFIGURATION",
      models,
    };
  } catch {
    return { status: "UNAVAILABLE", models: [] };
  } finally {
    clearTimeout(timer);
  }
}

function readGpuSummary() {
  try {
    const drmCards = fs.readdirSync("/sys/class/drm").filter((n) => /^card\d+$/.test(n));
    return { drmCards, detected: drmCards.length > 0 };
  } catch {
    return { drmCards: [], detected: false };
  }
}

/** Etap 2: Rozszerzone rozpoznanie usług hosta w tle (CLI, PipeWire, GPU, Ollama, USB Serial). */
export async function runBackgroundDiscovery({ root, hostId, checkOllama = true } = {}) {
  const cleanHostId = sanitizeHostId(hostId);
  const hostDir = path.join(root, "cache", "hosts", cleanHostId);
  fs.mkdirSync(hostDir, { recursive: true });

  const fastProfile = readJsonSafe(path.join(hostDir, "host-profile.json")) || runFastStartAssimilation({ root, hostId: cleanHostId });
  const integrations = probeHostIntegrations();
  const ollama = checkOllama ? await probeOllamaShort(600) : { status: "SKIPPED", models: [] };
  const gpu = readGpuSummary();

  const discovery = {
    hostId: cleanHostId,
    hostname: fastProfile.hostname,
    discoveredAt: new Date().toISOString(),
    sessionType: integrations.sessionType,
    binaries: integrations.binaries,
    serialPorts: integrations.serialPorts,
    printerHardwareState: integrations.printerHardwareState,
    pipewireAvailable: Boolean(integrations.binaries.wpctl?.available),
    gpu,
    ollama,
  };

  atomicWriteFileSync(path.join(hostDir, "host-discovery.json"), JSON.stringify(discovery, null, 2));
  return discovery;
}

/** Zwraca listę wszystkich zasymilowanych hostów z katalogu `cache/hosts/` bez mieszania ich danych. */
export function listKnownHosts(root) {
  const base = path.join(root, "cache", "hosts");
  if (!fs.existsSync(base)) return [];
  const entries = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory());
  return entries.map((d) => {
    const hDir = path.join(base, d.name);
    return {
      hostId: d.name,
      profile: readJsonSafe(path.join(hDir, "host-profile.json")),
      discovery: readJsonSafe(path.join(hDir, "host-discovery.json")),
    };
  });
}
