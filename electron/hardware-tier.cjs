/**
 * JARVIS 7.0 — Automatyczna Klasyfikacja Sprzętu (Auto-Scaling Tier)
 *
 * Przeniesienie JARVIS-a na jutrzejszy nowy komputer natychmiast odblokowuje wyższe limity:
 * większy indeks FTS5, większy cache RAM TTS, rekomendację lokalnego modelu Ollama oraz flagi GPU.
 */
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");

function classifyHardwareTier(specs = {}) {
  const ramGb = Math.max(0.5, Number(specs.ramGb) || 4);
  const cores = Math.max(1, Number(specs.cores) || 2);
  const hasAvx2 = Boolean(specs.hasAvx2);
  const hasDedicatedGpu = Boolean(specs.hasDedicatedGpu);
  const isUsbRoot = Boolean(specs.isUsbRoot);
  const isNvme = Boolean(specs.isNvme);

  if (ramGb >= 31 && hasAvx2 && (hasDedicatedGpu || isNvme)) {
    return {
      tier: "SOVEREIGN_BEAST",
      label: "Sovereign Beast (Ultra)",
      qualityTier: "ULTRA",
      ftsMaxFiles: 6000,
      ftsMaxPdfs: 300,
      ttsCacheLimit: 400,
      ollamaRecommended: true,
      recommendedLocalModel: hasDedicatedGpu ? "qwen2.5:32b" : "qwen2.5:14b",
      disableGpuFlags: false,
      summary: `${ramGb.toFixed(1)} GB RAM · ${cores} wątków · AVX2${hasDedicatedGpu ? " · dedykowane GPU" : ""}${isNvme ? " · NVMe" : ""}`,
    };
  }
  if (ramGb >= 15 && hasAvx2 && !isUsbRoot) {
    return {
      tier: "WORKSTATION_PRO",
      label: "Workstation Pro (Wysoka moc)",
      qualityTier: "HIGH",
      ftsMaxFiles: 3000,
      ftsMaxPdfs: 150,
      ttsCacheLimit: 250,
      ollamaRecommended: true,
      recommendedLocalModel: "qwen2.5:14b",
      disableGpuFlags: false,
      summary: `${ramGb.toFixed(1)} GB RAM · ${cores} wątków · AVX2${hasDedicatedGpu ? " · dedykowane GPU" : ""}${isNvme ? " · NVMe" : ""}`,
    };
  }
  if (ramGb >= 7.5 && hasAvx2 && !isUsbRoot) {
    return {
      tier: "STANDARD_PC",
      label: "Standard PC (Zbalansowany)",
      qualityTier: "BALANCED",
      ftsMaxFiles: 1500,
      ftsMaxPdfs: 80,
      ttsCacheLimit: 160,
      ollamaRecommended: true,
      recommendedLocalModel: "qwen2.5:7b",
      disableGpuFlags: false,
      summary: `${ramGb.toFixed(1)} GB RAM · ${cores} wątków · AVX2`,
    };
  }
  return {
    tier: "ECO_LEGACY",
    label: "Eco Legacy (Tryb oszczędny)",
    qualityTier: "CORE",
    ftsMaxFiles: 600,
    ftsMaxPdfs: 40,
    ttsCacheLimit: 80,
    ollamaRecommended: false,
    recommendedLocalModel: null,
    disableGpuFlags: true,
    summary: `${ramGb.toFixed(1)} GB RAM · ${cores} wątków${hasAvx2 ? " · AVX2" : " · bez AVX2"}${isUsbRoot ? " · USB" : ""}`,
  };
}

let cachedTier = null;

function readCpuFlags() {
  try {
    const txt = fs.readFileSync("/proc/cpuinfo", "utf8");
    const m = /^flags\s*:\s*(.+)$/m.exec(txt);
    return m ? m[1].toLowerCase().split(/\s+/) : [];
  } catch {
    return [];
  }
}

function detectGpuSummary() {
  try {
    const out = execFileSync("lspci", ["-nn"], { encoding: "utf8", timeout: 2500 });
    const lines = out.split("\n").filter((l) => /vga compatible|3d controller|display controller/i.test(l));
    const joined = lines.join(" | ");
    const hasDedicated = /(nvidia|geforce|rtx|gtx|quadro|radeon rx|radeon pro|arc\s+a\d)/i.test(joined);
    return { raw: joined.slice(0, 220), hasDedicatedGpu: hasDedicated };
  } catch {
    return { raw: "", hasDedicatedGpu: false };
  }
}

function detectStorageSummary() {
  try {
    const out = execFileSync("lsblk", ["-no", "TRAN,MOUNTPOINT"], { encoding: "utf8", timeout: 2500 });
    const lines = out.split("\n").map((l) => l.trim()).filter(Boolean);
    const rootLine = lines.find((l) => /\s+\/$/.test(l)) || "";
    return {
      isUsbRoot: /^usb\b/i.test(rootLine),
      isNvme: /^nvme\b/i.test(rootLine) || lines.some((l) => /^nvme\b/i.test(l)),
    };
  } catch {
    return { isUsbRoot: false, isNvme: false };
  }
}

function detectHardwareTier(force = false) {
  if (cachedTier && !force) return cachedTier;
  const ramGb = Math.round((os.totalmem() / (1024 * 1024 * 1024)) * 10) / 10;
  const cpus = os.cpus() || [];
  const cores = cpus.length || 1;
  const cpuModel = cpus[0] ? String(cpus[0].model || "").trim() : "CPU";
  const flags = readCpuFlags();
  const hasAvx2 = flags.includes("avx2");
  const hasAvx512 = flags.some((f) => f.startsWith("avx512"));
  const gpu = detectGpuSummary();
  const storage = detectStorageSummary();
  const classified = classifyHardwareTier({
    ramGb,
    cores,
    hasAvx2,
    hasDedicatedGpu: gpu.hasDedicatedGpu,
    isUsbRoot: storage.isUsbRoot,
    isNvme: storage.isNvme,
  });
  cachedTier = {
    ...classified,
    cpuModel,
    ramGb,
    freeRamGb: Math.round((os.freemem() / (1024 * 1024 * 1024)) * 10) / 10,
    cores,
    hasAvx2,
    hasAvx512,
    hasDedicatedGpu: gpu.hasDedicatedGpu,
    gpuInfo: gpu.raw || "nieznane",
    isUsbRoot: storage.isUsbRoot,
    isNvme: storage.isNvme,
    detectedAt: Date.now(),
  };
  return cachedTier;
}

module.exports = {
  classifyHardwareTier,
  detectHardwareTier,
};
