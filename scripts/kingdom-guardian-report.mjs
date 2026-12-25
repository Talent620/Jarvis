#!/usr/bin/env node
/**
 * ETAP 5 — Strażnik Królestwa (monitoring bez LLM, 0,00 zł).
 * Sprawdza: wolne miejsce `/` i `/mnt/ai_space`, SMART (uczciwe „Brak danych” bez root),
 * usługi (Ollama :11434, Postgres :5432, Forge :3220), RAM/swap, temperaturę CPU (jeśli dostępna)
 * oraz dostępność skryptu kopii 3-lustrzanej (cloud-sync.mjs, commit e28091f).
 */

import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REPO_ROOT = "/home/qw/Jarvis-latest";

function checkPort(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let doneFlag = false;
    const done = (ok) => {
      if (doneFlag) return;
      doneFlag = true;
      try { sock.destroy(); } catch { /* ignore */ }
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(false));
    sock.once("error", () => done(false));
    sock.connect(port, host);
  });
}

function readDiskStats(mountPath) {
  if (!fs.existsSync(mountPath)) return { mount: mountPath, exists: false };
  try {
    const out = execFileSync("df", ["-Pk", mountPath], { encoding: "utf8", timeout: 4000 }).trim().split("\n");
    const parts = (out[1] || "").trim().split(/\s+/);
    const totalGb = Number((Number(parts[1] || 0) / (1024 * 1024)).toFixed(1));
    const freeGb = Number((Number(parts[3] || 0) / (1024 * 1024)).toFixed(1));
    const usedPct = Number(String(parts[4] || "0").replace("%", "")) || 0;
    return { mount: mountPath, exists: true, totalGb, freeGb, usedPct };
  } catch {
    return { mount: mountPath, exists: true, error: "df_failed" };
  }
}

function readRamInfo() {
  let availMb = Math.round(os.freemem() / (1024 * 1024));
  let totalMb = Math.round(os.totalmem() / (1024 * 1024));
  let swapFreeMb = 0;
  try {
    const raw = fs.readFileSync("/proc/meminfo", "utf8");
    const mA = /MemAvailable:\s+(\d+)\s+kB/.exec(raw);
    const mT = /MemTotal:\s+(\d+)\s+kB/.exec(raw);
    const mS = /SwapFree:\s+(\d+)\s+kB/.exec(raw);
    if (mA) availMb = Math.round(Number(mA[1]) / 1024);
    if (mT) totalMb = Math.round(Number(mT[1]) / 1024);
    if (mS) swapFreeMb = Math.round(Number(mS[1]) / 1024);
  } catch { /* ignore */ }
  return { availMb, totalMb, swapFreeMb };
}

function readCpuTempC() {
  try {
    const raw = fs.readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8").trim();
    const val = Number(raw);
    if (Number.isFinite(val) && val > 0) return Math.round(val / 1000);
  } catch { /* ignore */ }
  return null;
}

function readSmartStatus() {
  try {
    execFileSync("which", ["smartctl"], { stdio: "pipe", timeout: 2000 });
    return "Dostępny smartctl (odczyt dysków wymaga uprawnień root/sudo)";
  } catch {
    return "Brak danych (smartctl niedostępny)";
  }
}

export async function buildKingdomGuardianReport() {
  const [ollama, postgres, forge] = await Promise.all([
    checkPort("127.0.0.1", 11434),
    checkPort("127.0.0.1", 5432),
    checkPort("127.0.0.1", 3220),
  ]);
  const rootDisk = readDiskStats("/");
  const aiDisk = readDiskStats("/mnt/ai_space");
  const ram = readRamInfo();
  const tempC = readCpuTempC();
  const backupScriptOk = fs.existsSync(path.join(REPO_ROOT, "scripts", "cloud-sync.mjs"));

  const alerts = [];
  if (rootDisk.exists && rootDisk.usedPct >= 90) alerts.push(`Dysk / ma ${rootDisk.usedPct}% zajęte.`);
  if (aiDisk.exists && aiDisk.usedPct >= 90) alerts.push(`Dysk /mnt/ai_space ma ${aiDisk.usedPct}% zajęte.`);
  if (ram.availMb < 600) alerts.push(`Mało wolnego RAM: ${ram.availMb} MB.`);
  if (!ollama) alerts.push("Ollama (:11434) nie odpowiada.");

  const linesPl = [
    `Strażnik Królestwa — ${alerts.length === 0 ? "SPOKOJNIE" : `UWAGA (${alerts.length})`}`,
    `Dysk /: ${rootDisk.freeGb ?? "?"} GB wolne (${rootDisk.usedPct ?? "?"}% zajęte)`,
    `Dysk /mnt/ai_space: ${aiDisk.exists ? `${aiDisk.freeGb ?? "?"} GB wolne (${aiDisk.usedPct ?? "?"}% zajęte)` : "niezamontowany"}`,
    `RAM: ${ram.availMb}/${ram.totalMb} MB wolne · swap wolny: ${ram.swapFreeMb} MB`,
    `Temperatura CPU: ${tempC !== null ? `${tempC} °C` : "Brak danych"}`,
    `SMART: ${readSmartStatus()}`,
    `Usługi: Ollama=${ollama ? "OK" : "OFF"} · Postgres=${postgres ? "OK" : "OFF"} · Forge:3220=${forge ? "OK" : "OFF"}`,
    `Kopia 3-lustrzana (cloud-sync.mjs): ${backupScriptOk ? "gotowa" : "brak skryptu"}`,
    alerts.length > 0 ? `Alerty: ${alerts.join(" ")}` : "Brak pilnych alertów.",
  ];

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    alerts,
    disks: [rootDisk, aiDisk],
    ram,
    tempC,
    services: { ollama, postgres, forge },
    backupScriptOk,
    textPl: linesPl.slice(0, 10).join("\n"),
  };
}

async function main() {
  const rep = await buildKingdomGuardianReport();
  if (process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify(rep, null, 2) + "\n");
  } else {
    process.stdout.write(rep.textPl + "\n");
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  void main();
}
