#!/usr/bin/env node
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, readFileSync, readdirSync, statfsSync, writeFileSync, chmodSync, lstatSync, renameSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CLOUD_CONTROL_COOKIE } from "./cloudpc-auth.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "127.0.0.1";
const PORT = Number(process.env.CLOUDPC_CONTROL_PORT || 4175);
const STATE_ROOT = process.env.CLOUDPC_STATE_ROOT || path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"), "jarvis-cloud-desktop");
const CONFIG_FILE = process.env.CLOUDPC_COLAB_CONFIG || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "jarvis", "cloud-desktop-colab.env");
const SESSION_KEY = path.join(STATE_ROOT, "control-session.key");
const PAIRING_FILE = path.join(STATE_ROOT, "control-pairing.json");
const BUDGET_FILE = path.join(STATE_ROOT, "cloud-control-budget.json");
const USAGE_FILE = path.join(STATE_ROOT, "colab-usage-ledger.json");
const DEFAULT_BUDGET = Object.freeze({ sessionLimitCu: 10, monthlyLimitCu: 0, sessionMaxMinutes: 90, autoStopOnLimit: true });
const COOKIE_NAME = CLOUD_CONTROL_COOKIE;
const SESSION_MS = 24 * 60 * 60 * 1000;
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_JOBS = 60;
const jobs = new Map();
let cpuPrevious = readCpuCounters();
let sessionKey;

function ensurePrivateState() {
  if (existsSync(STATE_ROOT) && lstatSync(STATE_ROOT).isSymbolicLink()) throw new Error("Cloud PC state directory cannot be a symlink");
  mkdirSync(STATE_ROOT, { recursive: true, mode: 0o700 });
  chmodSync(STATE_ROOT, 0o700);
  if (existsSync(SESSION_KEY)) {
    if (lstatSync(SESSION_KEY).isSymbolicLink()) throw new Error("Cloud PC session key cannot be a symlink");
    sessionKey = readFileSync(SESSION_KEY);
    if (sessionKey.length !== 32) throw new Error("Cloud PC session key has invalid length");
    chmodSync(SESSION_KEY, 0o600);
  } else {
    sessionKey = randomBytes(32);
    writeFileSync(SESSION_KEY, sessionKey, { mode: 0o600, flag: "wx" });
  }
}

function readPrivateJson(file, fallback) {
  try {
    const st = lstatSync(file);
    if (st.isSymbolicLink() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0) throw new Error("Private state file has unsafe ownership or permissions");
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}
function writePrivateJson(file, value) {
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) throw new Error("Refusing to replace a symlinked private state file");
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
    chmodSync(file, 0o600);
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* temporary file may not exist */ }
    throw error;
  }
}
function readBudget() {
  const data = readPrivateJson(BUDGET_FILE, DEFAULT_BUDGET);
  return {
    sessionLimitCu: Math.max(1, Math.min(120, Number(data.sessionLimitCu) || DEFAULT_BUDGET.sessionLimitCu)),
    monthlyLimitCu: Math.max(0, Math.min(5000, Number(data.monthlyLimitCu) || 0)),
    sessionMaxMinutes: Math.max(15, Math.min(180, Number(data.sessionMaxMinutes) || DEFAULT_BUDGET.sessionMaxMinutes)),
    autoStopOnLimit: data.autoStopOnLimit !== false,
  };
}
function readUsageLedger() {
  const data = readPrivateJson(USAGE_FILE, { schemaVersion: 1, months: {} });
  if (data.schemaVersion !== 1 || !data.months || typeof data.months !== "object" || Array.isArray(data.months)) throw new Error("Colab CU ledger format is invalid");
  return data;
}
function currentMonthKey() { return new Date().toISOString().slice(0, 7); }
function monthlyUsage(ledger = readUsageLedger()) {
  const month = ledger.months[currentMonthKey()] || {};
  return Object.values(month).reduce((total, entry) => total + Math.max(0, Number(entry?.maxObservedCu) || 0), 0);
}
function recordColabUsage(sessionId, cuSpent) {
  if (typeof sessionId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(sessionId) || !Number.isFinite(Number(cuSpent)) || Number(cuSpent) < 0) return monthlyUsage();
  const ledger = readUsageLedger();
  const monthKey = currentMonthKey();
  const month = ledger.months[monthKey] || Object.create(null);
  const previous = Math.max(0, Number(month[sessionId]?.maxObservedCu) || 0);
  const next = Math.max(previous, Number(cuSpent));
  if (next > previous || !ledger.months[monthKey]) {
    month[sessionId] = { maxObservedCu: next, updatedAt: new Date().toISOString() };
    ledger.months = Object.fromEntries(Object.entries({ ...ledger.months, [monthKey]: month }).filter(([key]) => key >= currentMonthKey().slice(0, 4) + "-01"));
    writePrivateJson(USAGE_FILE, ledger);
  }
  return monthlyUsage(ledger);
}
function effectiveCuLimit(budget, monthUsedCu, workerLimitCu) {
  const candidates = [budget.sessionLimitCu, Number(workerLimitCu)].filter((value) => Number.isFinite(value) && value > 0);
  if (budget.monthlyLimitCu > 0) candidates.push(Math.max(0, budget.monthlyLimitCu - monthUsedCu));
  return candidates.length ? Math.min(...candidates) : null;
}

function digest(value) { return createHash("sha256").update(value).digest(); }
function safeEqual(a, b) { return a.length === b.length && timingSafeEqual(a, b); }
function json(res, status, value, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(value));
}
function requestOrigin(req) { return String(req.headers["x-jarvis-original-origin"] || req.headers.origin || ""); }
function requestHost(req) { return String(req.headers["x-jarvis-original-host"] || ""); }
function isAllowedOrigin(origin, host) {
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" && ["http://127.0.0.1:4173", "http://localhost:4173", "http://127.0.0.1:4174", "http://localhost:4174", "http://127.0.0.1:5173", "http://localhost:5173"].includes(url.origin)) ||
      (url.protocol === "https:" && (url.hostname.toLowerCase().endsWith(".ts.net") || url.hostname.toLowerCase().endsWith(".trycloudflare.com")) && url.host.toLowerCase() === String(host || "").toLowerCase());
  } catch { return false; }
}
function readCookie(header) {
  for (const part of String(header || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === COOKIE_NAME) return rest.join("=");
  }
  return "";
}
function makeSession() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_MS, nonce: randomBytes(12).toString("base64url") })).toString("base64url");
  const signature = createHmac("sha256", sessionKey).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}
function validSession(req) {
  const token = readCookie(req.headers.cookie);
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  const expected = createHmac("sha256", sessionKey).update(payload).digest();
  let actual;
  try { actual = Buffer.from(signature, "base64url"); } catch { return false; }
  if (!safeEqual(expected, actual)) return false;
  try { return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).exp > Date.now(); } catch { return false; }
}
function cookieHeader(req) {
  const secure = requestOrigin(req).startsWith("https://") ? "; Secure" : "";
  return `${COOKIE_NAME}=${makeSession()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_MS / 1000)}${secure}`;
}
async function bodyJson(req, max = 24 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Invalid JSON body"), { status: 400 }); }
}
function parsePairingFile() {
  try {
    const st = lstatSync(PAIRING_FILE);
    if (st.isSymbolicLink() || (st.mode & 0o077) !== 0 || st.uid !== process.getuid()) return null;
    const value = JSON.parse(readFileSync(PAIRING_FILE, "utf8"));
    return value.expiresAt > Date.now() && /^[a-f0-9]{64}$/.test(value.codeHash) ? value : null;
  } catch { return null; }
}
function consumePairing(code) {
  const record = parsePairingFile();
  if (!record || typeof code !== "string" || code.length > 128) return false;
  const actual = digest(code.trim());
  const expected = Buffer.from(record.codeHash, "hex");
  if (!safeEqual(actual, expected)) return false;
  try { writeFileSync(PAIRING_FILE, "", { flag: "w", mode: 0o600 }); } catch { /* expired code remains unusable */ }
  return true;
}
function parseColabConfig() {
  try {
    const st = lstatSync(CONFIG_FILE);
    if (st.isSymbolicLink() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0) return null;
    const data = Object.create(null);
    for (const line of readFileSync(CONFIG_FILE, "utf8").split(/\r?\n/)) {
      const match = line.match(/^(JARVIS_COLAB_URL|JARVIS_COLAB_TOKEN|JARVIS_COLAB_MAX_CU)=([^\r\n]*)$/);
      if (match) data[match[1]] = match[2];
    }
    const url = new URL(data.JARVIS_COLAB_URL || "");
    if (!data.JARVIS_COLAB_TOKEN || !["https:", "http:"].includes(url.protocol)) return null;
    if (url.protocol === "http:" && !["127.0.0.1", "localhost", "::1"].includes(url.hostname)) return null;
    return { url: url.origin, token: data.JARVIS_COLAB_TOKEN, maxCu: Number(data.JARVIS_COLAB_MAX_CU) || null };
  } catch { return null; }
}
async function fetchJson(url, options = {}, timeoutMs = 1800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, redirect: "error" });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, data: await response.json() };
  } catch (error) {
    return { ok: false, error: error?.name === "AbortError" ? "timeout" : "unreachable" };
  } finally { clearTimeout(timer); }
}
const stoppingSessions = new Set();
async function applyWorkerBudget(budget = readBudget(), config = parseColabConfig()) {
  if (!config) return { state: "not_connected" };
  let ledger;
  try { ledger = readUsageLedger(); } catch { return { state: "ledger_error" }; }
  const monthUsed = monthlyUsage(ledger);
  const limit = effectiveCuLimit(budget, monthUsed, config.maxCu);
  if (budget.monthlyLimitCu > 0 && limit !== null && limit < 1) return { state: "monthly_limit_reached" };
  const payload = { session_max_min: budget.sessionMaxMinutes };
  if (limit !== null) payload.cu_limit = Math.max(1, Math.min(120, Number(limit.toFixed(2))));
  const result = await fetchJson(`${config.url}/api/limits`, {
    method: "POST",
    headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  }, 2500);
  return result.ok && result.data?.ok === true ? { state: "applied", limitCu: payload.cu_limit } : { state: "unavailable" };
}
async function stopWorkerIfOverBudget(data, config, budget = readBudget(), monthUsedCu = null) {
  if (!budget.autoStopOnLimit) return { stopped: false, reason: null };
  const measurement = data.cu_measurement === "estimated_from_user_configured_rate" || data.cu_measurement === "measured";
  const sessionCu = Number(data.cu_spent_estimated);
  const workerLimit = Number(data.cu_limit) || config.maxCu;
  const used = monthUsedCu ?? monthlyUsage();
  const effectiveLimit = effectiveCuLimit(budget, used, workerLimit);
  const sessionExceeded = measurement && Number.isFinite(sessionCu) && effectiveLimit !== null && sessionCu >= effectiveLimit * 0.9;
  const monthlyExceeded = budget.monthlyLimitCu > 0 && used >= budget.monthlyLimitCu;
  const timeExceeded = Number(data.uptime_sec) >= budget.sessionMaxMinutes * 60 || Number(data.expires_in_min) <= 0;
  const reason = monthlyExceeded ? "monthly CU limit" : sessionExceeded ? "session CU safety threshold" : timeExceeded ? "session time limit" : null;
  const sessionId = String(data.session_id || "unknown").slice(0, 128);
  const key = `${config.url}:${sessionId}`;
  if (!reason || stoppingSessions.has(key)) return { stopped: false, reason };
  stoppingSessions.add(key);
  const result = await fetchJson(`${config.url}/api/shutdown`, { method: "POST", headers: { authorization: `Bearer ${config.token}` } }, 6000);
  if (result.ok && result.data?.ok === true) {
    process.stdout.write(`Cloud Control requested Colab runtime stop: ${reason}.\n`);
    return { stopped: true, reason };
  }
  stoppingSessions.delete(key);
  process.stderr.write(`Cloud Control could not stop Colab runtime after ${reason}.\n`);
  return { stopped: false, reason, error: result.status || result.error || "unreachable" };
}
let remoteMonitorBusy = false;
async function monitorRemoteBudget() {
  if (remoteMonitorBusy) return;
  const config = parseColabConfig();
  if (!config) return;
  remoteMonitorBusy = true;
  try {
    const result = await fetchJson(`${config.url}/health`, { headers: { authorization: `Bearer ${config.token}` } }, 2500);
    if (!result.ok || result.data?.ok !== true) return;
    const data = result.data;
    const used = recordColabUsage(data.session_id, Number(data.cu_spent_estimated));
    await stopWorkerIfOverBudget(data, config, readBudget(), used);
  } catch (error) {
    process.stderr.write(`Cloud Control budget monitor unavailable: ${safeOutput(error.message)}\n`);
  } finally { remoteMonitorBusy = false; }
}
function readCpuCounters() {
  try {
    const [line] = readFileSync("/proc/stat", "utf8").split("\n");
    const values = line.trim().split(/\s+/).slice(1).map(Number);
    return { total: values.reduce((a, b) => a + b, 0), idle: values[3] + (values[4] || 0) };
  } catch { return null; }
}
function cpuPercent() {
  const current = readCpuCounters();
  if (!current || !cpuPrevious) { cpuPrevious = current; return null; }
  const total = current.total - cpuPrevious.total;
  const idle = current.idle - cpuPrevious.idle;
  cpuPrevious = current;
  return total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : null;
}
function readMemory() {
  try {
    const values = Object.fromEntries(readFileSync("/proc/meminfo", "utf8").split("\n").map((line) => {
      const match = line.match(/^([^:]+):\s+(\d+)\s+kB$/);
      return match ? [match[1], Number(match[2]) * 1024] : ["", 0];
    }));
    const total = values.MemTotal || 0;
    const available = values.MemAvailable || 0;
    return { totalBytes: total, usedBytes: Math.max(0, total - available), availableBytes: available, percent: total ? Math.round((total - available) / total * 1000) / 10 : null };
  } catch { return null; }
}
function readTemperature() {
  const values = [];
  const add = (name, value) => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 10000 && n < 150000 && /cpu|package|core|x86|thermal/i.test(name)) values.push({ name, celsius: Math.round(n / 1000 * 10) / 10 });
  };
  try {
    for (const zone of readdirSync("/sys/class/thermal")) {
      if (!zone.startsWith("thermal_zone")) continue;
      const dir = path.join("/sys/class/thermal", zone);
      let label = "";
      try { label = readFileSync(path.join(dir, "type"), "utf8").trim(); } catch { /* unavailable */ }
      try { add(label, readFileSync(path.join(dir, "temp"), "utf8").trim()); } catch { /* unavailable */ }
    }
    for (const chip of readdirSync("/sys/class/hwmon")) {
      const dir = path.join("/sys/class/hwmon", chip);
      let name = "";
      try { name = readFileSync(path.join(dir, "name"), "utf8").trim(); } catch { /* unavailable */ }
      for (const file of readdirSync(dir).filter((entry) => /^temp\d+_input$/.test(entry))) {
        try { add(name, readFileSync(path.join(dir, file), "utf8").trim()); } catch { /* unavailable */ }
      }
    }
  } catch { /* thermal sensors are optional */ }
  return values.length ? values.sort((a, b) => b.celsius - a.celsius)[0] : null;
}
function readDisk() {
  try {
    const { blocks, bfree, bsize } = statfsSync("/");
    const totalBytes = blocks * bsize;
    const availableBytes = bfree * bsize;
    return { totalBytes, availableBytes, usedBytes: totalBytes - availableBytes, percent: totalBytes ? Math.round((totalBytes - availableBytes) / totalBytes * 1000) / 10 : null };
  } catch { return null; }
}
function safeOutput(value) {
  return String(value || "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/(token|secret|password|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .slice(0, 20_000);
}
async function systemctl(args) {
  try {
    const { stdout } = await execFileAsync("systemctl", ["--user", ...args], { timeout: 2500, maxBuffer: 16_000 });
    return stdout.trim();
  } catch (error) { return String(error?.stdout || "").trim() || null; }
}
async function commandVersion(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, { timeout: 1500, maxBuffer: 16_000 });
    return (stdout || stderr).trim();
  } catch { return null; }
}
async function gpuMetrics() {
  try {
    const { stdout } = await execFileAsync("nvidia-smi", ["--query-gpu=name,memory.total,memory.used,utilization.gpu,temperature.gpu", "--format=csv,noheader,nounits"], { timeout: 1600, maxBuffer: 4096 });
    const [name, total, used, utilization, temperature] = stdout.trim().split(",").map((v) => v.trim());
    if (!name) return { state: "unknown", name: null };
    return { state: "online", name, vramTotalMiB: Number(total) || null, vramUsedMiB: Number(used) || null, utilizationPercent: Number(utilization) || 0, temperatureC: Number(temperature) || null };
  } catch {
    const lspci = await commandVersion("lspci", ["-nn"]);
    const found = lspci?.split("\n").find((line) => /vga compatible controller|3d controller|display controller/i.test(line));
    return { state: found ? "unknown" : "offline", name: found?.replace(/^.*?:\s*/, "") || null, detail: found ? "Adapter wykryty; nie ma dostępnego odczytu telemetrii GPU." : "Brak dostępnej karty GPU do telemetrii." };
  }
}
async function tailscaleMetrics() {
  try {
    const { stdout } = await execFileAsync("tailscale", ["status", "--json"], { timeout: 2500, maxBuffer: 128_000 });
    const data = JSON.parse(stdout);
    const self = data.Self || {};
    const peers = Object.values(data.Peer || {});
    const onlinePeers = peers.filter((peer) => peer.Online).length;
    const serve = await commandVersion("tailscale", ["serve", "status"]);
    const dnsName = String(self.DNSName || "").replace(/\.$/, "");
    const serving = Boolean(serve && /127\.0\.0\.1:4174/.test(serve) && dnsName.endsWith(".ts.net"));
    return {
      state: self.Online && serving ? "online" : self.Online ? "degraded" : "offline",
      loggedIn: Boolean(self.Online),
      dnsName: serving ? dnsName : null,
      privateUrl: serving ? `https://${dnsName}/` : null,
      peersOnline: onlinePeers,
      version: await commandVersion("tailscale", ["version"]),
      serveConfigured: serving,
    };
  } catch {
    return { state: "offline", loggedIn: false, dnsName: null, privateUrl: null, peersOnline: 0, serveConfigured: false, detail: "Tailscale CLI jest niedostępny albo urządzenie nie jest zalogowane." };
  }
}
async function colabMetrics() {
  const config = parseColabConfig();
  if (!config) return { state: "offline", configured: false, detail: "Colab nie jest sparowany." };
  const result = await fetchJson(`${config.url}/health`, { headers: { authorization: `Bearer ${config.token}` } }, 2200);
  if (!result.ok || result.data?.ok !== true) return { state: "offline", configured: true, detail: result.status ? `Worker odpowiedział HTTP ${result.status}.` : "Sparowany worker Colab jest niedostępny." };
  const data = result.data;
  const budget = readBudget();
  const monthUsedCu = recordColabUsage(data.session_id, Number(data.cu_spent_estimated));
  const autoStop = await stopWorkerIfOverBudget(data, config, budget, monthUsedCu);
  return {
    state: "online", configured: true,
    sessionId: String(data.session_id || "").slice(0, 32),
    gpu: typeof data.gpu === "string" ? data.gpu.slice(0, 120) : "unknown",
    vramTotalGb: Number(data.vram_gb) || null,
    vramUsedGb: Number(data.vram_used_gb) || null,
    vramFreeGb: Number(data.vram_free_gb) || null,
    model: typeof data.model === "string" ? data.model.slice(0, 120) : "unknown",
    uptimeSec: Number(data.uptime_sec) || 0,
    expiresInMin: Number(data.expires_in_min) || 0,
    cuSpent: Number(data.cu_spent_estimated) || 0,
    cuMeasurement: data.cu_measurement === "estimated_from_user_configured_rate" ? "estimated" : data.cu_measurement === "measured" ? "measured" : "unknown",
    cuRatePerHour: Number(data.cu_rate_per_hour_estimated) || null,
    cuLimit: Number(data.cu_limit) || config.maxCu,
    monthUsedCu,
    autoStop: autoStop.stopped ? autoStop.reason : null,
    cuBalance: null,
    cuBalanceSource: "not_exposed_by_runtime_api",
    requests: Number(data.requests_count) || 0,
    tokensPerSec: Number(data.tokens_per_sec) || null,
  };
}
async function serviceState(name, url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1300);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "error" });
    if (!response.ok) return { state: "error", detail: `HTTP ${response.status}` };
    if (response.headers.get("content-type")?.includes("application/json")) {
      const payload = await response.json();
      if (payload?.ok === false) return { state: "degraded", detail: "Endpoint zwrócił ok=false." };
    }
    return { state: "online", detail: "Odpowiada na lokalnym endpointcie." };
  } catch (error) {
    const processScripts = {
      forge: "/forge/server.mjs",
      liveVoice: "/live-voice/server.mjs",
      cloudDesktop: "vite preview",
      privateProxy: "/scripts/cloudpc-private-proxy.mjs",
    };
    const expected = processScripts[name];
    if (expected) {
      try {
        const pidFile = path.join(STATE_ROOT, "pids", `${name === "liveVoice" ? "live" : name === "cloudDesktop" ? "ui" : name === "privateProxy" ? "private" : name}.pid`);
        const pid = Number(readFileSync(pidFile, "utf8").trim());
        const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
        if (Number.isInteger(pid) && pid > 1 && cmdline.includes(expected)) return { state: "starting", detail: "Proces działa; endpoint jeszcze nie odpowiada." };
      } catch { /* no launcher-owned process is ready */ }
    }
    return { state: "offline", detail: error?.name === "AbortError" ? "Timeout endpointu." : "Usługa nie odpowiada." };
  } finally { clearTimeout(timer); }
}
async function metrics() {
  const [forge, live, ui, mainUnit, controlUnit, gpu, tailscale, colab, profileList, currentProfile] = await Promise.all([
    serviceState("forge", "http://127.0.0.1:3220/api/health"),
    serviceState("live", "http://127.0.0.1:3230/api/health"),
    serviceState("ui", "http://127.0.0.1:4173/"),
    systemctl(["is-active", "jarvis-cloud-desktop.service"]),
    systemctl(["is-active", "jarvis-cloud-control.service"]),
    gpuMetrics(), tailscaleMetrics(), colabMetrics(),
    commandVersion("powerprofilesctl", ["list"]),
    commandVersion("powerprofilesctl", ["get"]),
  ]);
  const powerProfiles = (profileList || "").split("\n").map((line) => line.match(/^\s*(?:\*\s*)?([a-z][a-z-]*):\s*$/)?.[1]).filter(Boolean);
  const temp = readTemperature();
  const memory = readMemory();
  const cpu = cpuPercent();
  const disk = readDisk();
  const proxy = await serviceState("proxy", `http://127.0.0.1:${process.env.CLOUDPC_PRIVATE_PROXY_PORT || 4174}/_cloudpc/health`);
  const budget = readBudget();
  const ledger = readUsageLedger();
  const monthlyCuUsed = monthlyUsage(ledger);
  return {
    sampledAt: new Date().toISOString(),
    host: { hostname: os.hostname(), platform: os.platform(), arch: os.arch(), cores: os.cpus().length, loadAvg: os.loadavg(), unit: mainUnit || "unknown", controlUnit: controlUnit || "unknown" },
    services: {
      jarvisCore: {
        state: forge.state === "online" && live.state === "online" ? "online" : forge.state === "error" || live.state === "error" ? "error" : forge.state === "starting" || live.state === "starting" ? "starting" : forge.state === "offline" && live.state === "offline" ? "offline" : "degraded",
        detail: `Forge ${forge.state}; Live Voice ${live.state}.`,
      },
      forge, liveVoice: live, cloudDesktop: ui, privateProxy: proxy,
      tailscale, colab,
      localGpu: gpu,
      remoteGpu: { state: colab.state === "online" ? "online" : colab.configured ? "offline" : "unknown", name: colab.gpu || null, vramTotalGb: colab.vramTotalGb || null, vramUsedGb: colab.vramUsedGb || null },
    },
    resources: { cpuPercent: cpu, cpuTemperatureC: temp?.celsius ?? null, temperatureSensor: temp?.name || null, memory, disk, gpu, power: { current: currentProfile || "unknown", supported: powerProfiles } },
      activeServices: [
        ...(mainUnit === "active" ? ["jarvis-cloud-desktop.service"] : []),
        ...(controlUnit === "active" ? ["jarvis-cloud-control.service"] : []),
        ...(forge.state === "online" ? ["forge"] : []),
        ...(live.state === "online" ? ["live-voice"] : []),
        ...(ui.state === "online" ? ["vite preview"] : []),
        ...(tailscale.serveConfigured ? ["tailscale serve"] : []),
      ],
    colabBudget: {
      sessionLimitCu: budget.sessionLimitCu,
      workerSessionLimitCu: colab.configured ? colab.cuLimit : null,
      sessionMaxMinutes: budget.sessionMaxMinutes,
      autoStopOnLimit: budget.autoStopOnLimit,
      monthlyLimitCu: budget.monthlyLimitCu,
      monthlyUsedCu: monthlyCuUsed,
      monthlyRemainingCu: budget.monthlyLimitCu > 0 ? Math.max(0, budget.monthlyLimitCu - monthlyCuUsed) : null,
      monthlyLedgerValid: true,
      sessionUptimeSec: colab.configured ? colab.uptimeSec : 0,
      spentCu: colab.configured ? colab.cuSpent : null,
      measurement: colab.configured ? colab.cuMeasurement : "unknown",
      actualBalanceCu: null,
      balanceSource: "not_exposed_by_runtime_api",
      autoStopTriggered: colab.autoStop || null,
    },
  };
}
function createJob(action) {
  const job = { id: randomUUID(), action, state: "starting", startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, output: "" };
  jobs.set(job.id, job);
  while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value);
  return job;
}
function appendOutput(job, chunk) { job.output = safeOutput(job.output + chunk).slice(-20_000); }
function runProcess(job, args, input = "", timeoutMs = 120_000) {
  return new Promise((resolve) => {
    job.state = "running";
    const [command, ...argv] = args;
    const child = spawn(command, argv, { cwd: ROOT, env: process.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, timeoutMs);
    child.stdout.on("data", (chunk) => appendOutput(job, chunk));
    child.stderr.on("data", (chunk) => appendOutput(job, chunk));
    child.on("error", (error) => appendOutput(job, `${error.message}\n`));
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      job.exitCode = Number.isInteger(code) ? code : signal ? 128 : 1;
      job.state = timedOut ? "error" : job.exitCode === 0 ? "completed" : "error";
      if (timedOut) appendOutput(job, "\nOperacja przekroczyła limit czasu i została zatrzymana.\n");
      job.finishedAt = new Date().toISOString();
      resolve(job);
    });
    child.stdin.end(input);
  });
}
async function waitForServices(job, timeoutMs = 45_000) {
  job.state = "starting";
  job.exitCode = null;
  job.finishedAt = null;
  const required = [
    ["Forge", "forge", "http://127.0.0.1:3220/api/health"],
    ["Live Voice", "liveVoice", "http://127.0.0.1:3230/api/health"],
    ["UI", "cloudDesktop", "http://127.0.0.1:4173/"],
    ["Cloud Control API", "control", "http://127.0.0.1:4175/_cloudpc/control/health"],
    ["proxy", "privateProxy", "http://127.0.0.1:4174/_cloudpc/health"],
  ];
  const deadline = Date.now() + timeoutMs;
  let latest = [];
  while (Date.now() < deadline) {
    latest = await Promise.all(required.map(async ([label, name, url]) => [label, await serviceState(name, url)]));
    if (latest.every(([, state]) => state.state === "online")) {
      job.state = "completed";
      job.exitCode = 0;
      job.finishedAt = new Date().toISOString();
      appendOutput(job, "Usługi JARVIS i Cloud Control są gotowe.\n");
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  job.state = "error";
  job.exitCode = 1;
  job.finishedAt = new Date().toISOString();
  appendOutput(job, `Timeout gotowości usług: ${latest.map(([name, state]) => `${name}=${state.state}`).join(", ")}\n`);
  return job;
}
async function runAction(job, body) {
  const launcher = path.join(ROOT, "scripts", "jarvis-cloud-desktop.sh");
  switch (job.action) {
    case "start": {
      const start = await runProcess(job, ["bash", launcher, "start"]);
      return start.exitCode === 0 ? waitForServices(job) : start;
    }
    case "stop": return runProcess(job, ["bash", launcher, "stop"]);
    case "restart": {
      if (await systemctl(["is-active", "jarvis-cloud-desktop.service"]) === "active") {
        const restart = await runProcess(job, ["systemctl", "--user", "restart", "jarvis-cloud-desktop.service"]);
        return restart.exitCode === 0 ? waitForServices(job) : restart;
      }
      await runProcess(job, ["bash", launcher, "stop"]);
      if (job.state === "error") return job;
      const start = await runProcess(job, ["bash", launcher, "start"]);
      return start.exitCode === 0 ? waitForServices(job) : start;
    }
    case "diagnostics": return runProcess(job, ["bash", launcher, "doctor"], "", 60_000);
    case "private-start": return runProcess(job, ["bash", launcher, "serve-private"]);
    case "private-stop": return runProcess(job, ["bash", launcher, "unserve-private"]);
    case "connect-colab": {
      const pairing = typeof body.pairing === "string" ? body.pairing.trim() : "";
      const maxCu = String(body.maxCu ?? "");
      if (!pairing.startsWith("jarvis-colab://") || pairing.length > 16_384 || !/^(?:[1-9]|[1-9]\d|1[01]\d|120)(?:\.\d+)?$/.test(maxCu)) {
        job.state = "error"; job.exitCode = 2; job.output = "Niepoprawny kod parowania lub limit CU (1–120)."; job.finishedAt = new Date().toISOString(); return job;
      }
      let ledger;
      try { ledger = readUsageLedger(); } catch {
        job.state = "error"; job.exitCode = 3; job.output = "Nie można odczytać bezpiecznego dziennika CU; połączenie wstrzymane."; job.finishedAt = new Date().toISOString(); return job;
      }
      const budget = readBudget();
      const monthUsed = monthlyUsage(ledger);
      const effectiveLimit = effectiveCuLimit(budget, monthUsed, Number(maxCu));
      if (effectiveLimit === null || effectiveLimit < 1) {
        job.state = "error"; job.exitCode = 3; job.output = "Miesięczny budżet CU został wyczerpany lub pozostało mniej niż 1 CU. Nie łączę runtime'u."; job.finishedAt = new Date().toISOString(); return job;
      }
      const connected = await runProcess(job, ["bash", launcher, "connect-colab"], `${pairing}\n${effectiveLimit.toFixed(2)}\n`);
      if (connected.exitCode !== 0) return connected;
      job.state = "running"; job.finishedAt = null;
      const applied = await applyWorkerBudget(budget, parseColabConfig());
      appendOutput(job, applied.state === "applied"
        ? `Zastosowano limity workera: maks. ${applied.limitCu} CU i ${budget.sessionMaxMinutes} min.\n`
        : "Parowanie zapisane. Limity workera zostaną ponowione po odzyskaniu połączenia; w międzyczasie działa lokalny limit Forge.\n");
      job.exitCode = 0; job.state = "completed"; job.finishedAt = new Date().toISOString(); return job;
    }
    case "disconnect-colab": return runProcess(job, ["bash", launcher, "disconnect-colab"]);
    case "benchmark": {
      job.state = "running";
      const start = performance.now();
      const deadline = start + 120;
      let count = 0; let x = 1;
      while (performance.now() < deadline) { x = (x * 1.0000001 + count % 7) % 100_000; count++; }
      job.output = `Lekki test CPU: ${Math.round(count / ((performance.now() - start) / 1000))} iteracji/s; 120 ms, wynik ${x.toFixed(2)}.\n`;
      job.exitCode = 0; job.state = "completed"; job.finishedAt = new Date().toISOString(); return job;
    }
    case "stop-remote": {
      const config = parseColabConfig();
      if (!config) { job.state = "error"; job.exitCode = 2; job.output = "Brak bezpiecznego parowania z Colab."; job.finishedAt = new Date().toISOString(); return job; }
      const response = await fetchJson(`${config.url}/api/shutdown`, { method: "POST", headers: { authorization: `Bearer ${config.token}` } }, 6000);
      job.state = response.ok && response.data?.ok ? "completed" : "error";
      job.exitCode = job.state === "completed" ? 0 : 1;
      job.output = response.ok ? "Wysłano polecenie zatrzymania zdalnego runtime'u Colab.\n" : `Nie udało się zatrzymać runtime'u (${response.status || response.error}).\n`;
      job.finishedAt = new Date().toISOString(); return job;
    }
    case "profile": {
      const profile = body.profile;
      const mapped = { eco: "power-saver", balanced: "balanced", max: "performance" }[profile];
      if (!mapped) { job.state = "error"; job.exitCode = 2; job.output = "Nieznany profil."; job.finishedAt = new Date().toISOString(); return job; }
      const supported = await commandVersion("powerprofilesctl", ["list"]);
      if (!supported || !new RegExp(`^\\s*(?:\\*\\s*)?${mapped}:\\s*$`, "m").test(supported)) {
        job.state = "error"; job.exitCode = 3;
        job.output = `Profil ${profile.toUpperCase()} nie jest obsługiwany przez power-profiles-daemon na tym komputerze; ustawienie nie zostało zmienione.\n`;
        job.finishedAt = new Date().toISOString(); return job;
      }
      return runProcess(job, ["powerprofilesctl", "set", mapped], "", 10_000);
    }
    default:
      job.state = "error"; job.exitCode = 2; job.output = "Akcja spoza dozwolonej listy."; job.finishedAt = new Date().toISOString(); return job;
  }
}
function pruneJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) if (job.finishedAt && Date.parse(job.finishedAt) < cutoff) jobs.delete(id);
}

async function handle(req, res, pathname) {
  pruneJobs();
  if (req.method === "OPTIONS") return json(res, 204, {}, { allow: "GET,POST,OPTIONS" });
  if (req.method === "GET" && pathname === "/_cloudpc/control/health") return json(res, 200, { ok: true, bind: HOST });
  if (req.method === "POST" && pathname === "/api/cloud-control/pair") {
    const origin = requestOrigin(req);
    if (!isAllowedOrigin(origin, requestHost(req))) return json(res, 403, { error: "Origin niedozwolony." });
    let body;
    try { body = await bodyJson(req, 2048); } catch (error) { return json(res, error.status || 400, { error: error.message }); }
    if (!consumePairing(body.code)) return json(res, 401, { error: "Kod parowania jest błędny, wykorzystany lub wygasł." });
    return json(res, 200, { ok: true, expiresInSec: SESSION_MS / 1000 }, { "set-cookie": cookieHeader(req) });
  }
  if (!validSession(req)) return json(res, 401, { error: "Wymagane jednorazowe parowanie Cloud Control." });
  if (req.method === "GET" && pathname === "/api/cloud-control/notebook") {
    const notebookPath = path.join(ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
    try {
      const notebook = readFileSync(notebookPath);
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": 'attachment; filename="JARVIS_COLAB_LIVE_PHONE.ipynb"',
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      return res.end(notebook);
    } catch (error) {
      if (error?.code === "ENOENT") return json(res, 503, { error: "Lokalny notebook Colab nie jest dostępny." });
      throw error;
    }
  }
  if (req.method === "GET" && pathname === "/api/cloud-control/status") return json(res, 200, await metrics());
  if (req.method === "POST" && pathname === "/api/cloud-control/budget") {
    if (!isAllowedOrigin(requestOrigin(req), requestHost(req))) return json(res, 403, { error: "Origin niedozwolony." });
    let body;
    try { body = await bodyJson(req, 2048); } catch (error) { return json(res, error.status || 400, { error: error.message }); }
    const sessionLimitCu = Number(body.sessionLimitCu);
    const monthlyLimitCu = Number(body.monthlyLimitCu);
    const sessionMaxMinutes = Number(body.sessionMaxMinutes);
    if (!Number.isFinite(sessionLimitCu) || sessionLimitCu < 1 || sessionLimitCu > 120 || !Number.isFinite(monthlyLimitCu) || monthlyLimitCu < 0 || monthlyLimitCu > 5000 || !Number.isFinite(sessionMaxMinutes) || sessionMaxMinutes < 15 || sessionMaxMinutes > 180 || typeof body.autoStopOnLimit !== "boolean") {
      return json(res, 400, { error: "Limity muszą mieścić się w zakresie: sesja 1–120 CU, miesiąc 0–5000 CU, czas 15–180 min." });
    }
    const budget = { sessionLimitCu, monthlyLimitCu, sessionMaxMinutes, autoStopOnLimit: body.autoStopOnLimit };
    try { writePrivateJson(BUDGET_FILE, { ...budget, updatedAt: new Date().toISOString() }); }
    catch { return json(res, 500, { error: "Nie udało się bezpiecznie zapisać lokalnego budżetu." }); }
    const workerUpdate = await applyWorkerBudget(budget);
    return json(res, 200, { ok: true, budget, workerUpdate: workerUpdate.state });
  }
  if (req.method === "GET" && pathname.startsWith("/api/cloud-control/jobs/")) {
    const job = jobs.get(pathname.slice("/api/cloud-control/jobs/".length));
    return job ? json(res, 200, job) : json(res, 404, { error: "Nie znaleziono operacji." });
  }
  if (req.method === "POST" && pathname === "/api/cloud-control/actions") {
    const origin = requestOrigin(req);
    if (!isAllowedOrigin(origin, requestHost(req))) return json(res, 403, { error: "Origin niedozwolony." });
    let body;
    try { body = await bodyJson(req); } catch (error) { return json(res, error.status || 400, { error: error.message }); }
    const allowed = new Set(["start", "stop", "restart", "diagnostics", "private-start", "private-stop", "connect-colab", "disconnect-colab", "benchmark", "stop-remote", "profile"]);
    if (!allowed.has(body.action)) return json(res, 400, { error: "Akcja spoza dozwolonej listy." });
    const job = createJob(body.action);
    void runAction(job, body).catch((error) => {
      job.state = "error"; job.exitCode = 1; job.output = safeOutput(error.message); job.finishedAt = new Date().toISOString();
    });
    return json(res, 202, { id: job.id, action: job.action, state: job.state });
  }
  if (req.method === "POST" && pathname === "/api/cloud-control/logout") {
    if (!isAllowedOrigin(requestOrigin(req), requestHost(req))) return json(res, 403, { error: "Origin niedozwolony." });
    return json(res, 200, { ok: true }, { "set-cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` });
  }
  return json(res, 404, { error: "Nieznany endpoint Cloud Control." });
}

ensurePrivateState();
const budgetMonitor = setInterval(() => { void monitorRemoteBudget(); }, 30_000);
budgetMonitor.unref();
void monitorRemoteBudget();
const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = new URL(req.url || "/", `http://${HOST}:${PORT}`).pathname; }
  catch { return json(res, 400, { error: "Invalid request URL" }); }
  void handle(req, res, pathname).catch((error) => {
    if (!res.headersSent) json(res, 500, { error: "Błąd lokalnego kontrolera." });
    else res.end();
    process.stderr.write(`cloud-control request error: ${safeOutput(error.message)}\n`);
  });
});
server.listen(PORT, HOST, () => process.stdout.write(`Jarvis Cloud Control API listening on ${HOST}:${PORT}\n`));
function shutdown() { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); }
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
