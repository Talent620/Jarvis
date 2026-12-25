#!/usr/bin/env node
/**
 * Warstwa 1 Strażnika Forge 24/7 — Watcher bez AI (0,00 zł, cykl co 3 min).
 *
 * Czyta GET /api/status/now (token z .jarvis-forge/runtime/connection.json — NIGDY nie loguje tokena),
 * sprawdza wolny RAM, dysk, `git status` i nowe commity `chore(forge-24x7):`.
 *
 * Wyzwala Antigravity (`agentapi new-conversation -- "<raport incydentu>"`) TYLKO gdy:
 *   a) no_signal dłużej niż 10 min,
 *   b) stopped_safe (bezpiecznik 3 porażek),
 *   c) 3 zadania SKIPPED_SAFE z rzędu,
 *   d) czerwony test po nowym nocnym commicie `chore(forge-24x7):`,
 *   e) wolny RAM poniżej progu przez 10 min.
 *
 * Bezpiecznik kosztów planu: maks. 3 wyzwolenia na noc (doba liczona w Europe/Warsaw).
 * Każde wyzwolenie zapisuje JSON w `events/` (ANTIGRAVITY_EXECUTABLE_DATA_DIR/events lub fallback).
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const DEFAULT_REPO_ROOT = "/home/qw/Jarvis-latest";
const DEFAULT_POLL_MS = 3 * 60 * 1000;
const TEN_MIN_MS = 10 * 60 * 1000;
const MAX_TRIGGERS_PER_NIGHT = 3;

export function warsawDateKey(nowMs = Date.now()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Warsaw",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(nowMs));
    const map = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = p.value;
    }
    return `${map.year || "2026"}-${map.month || "01"}-${map.day || "01"}`;
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function redactTextSafe(input, knownSecret = "") {
  let out = String(input || "");
  if (knownSecret && knownSecret.length >= 8) {
    out = out.split(knownSecret).join("[REDACTED_TOKEN]");
  }
  out = out.replace(/X-Forge-Token["']?\s*[:=]\s*["']?[A-Za-z0-9._-]+/gi, "X-Forge-Token=[REDACTED]");
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, "Bearer [REDACTED]");
  out = out.replace(/\b[a-f0-9]{48}\b/gi, "[REDACTED_HEX]");
  return out;
}

export function computeAdaptiveLowRamThresholdMb(totalMb) {
  if (!Number.isFinite(totalMb) || totalMb <= 0) return 600;
  if (totalMb >= 7000) return 1024;
  return Math.max(450, Math.min(1024, Math.round(totalMb * 0.16)));
}

export function readSystemRamSnapshot() {
  let availMb = Math.round(os.freemem() / (1024 * 1024));
  let totalMb = Math.round(os.totalmem() / (1024 * 1024));
  try {
    const meminfo = fs.readFileSync("/proc/meminfo", "utf8");
    const mAvail = /MemAvailable:\s+(\d+)\s+kB/.exec(meminfo);
    const mTotal = /MemTotal:\s+(\d+)\s+kB/.exec(meminfo);
    if (mAvail) availMb = Math.round(Number(mAvail[1]) / 1024);
    if (mTotal) totalMb = Math.round(Number(mTotal[1]) / 1024);
  } catch {
    // fallback do os.freemem / os.totalmem
  }
  return {
    availableMb: availMb,
    totalMb,
    thresholdMb: computeAdaptiveLowRamThresholdMb(totalMb),
  };
}

export function evaluateWatcherAnomalies({
  nowMs = Date.now(),
  beacon = null,
  queueStatus = null,
  ram = null,
  nightTestFailure = null,
  state = {},
}) {
  const prev = {
    noSignalSinceMs: state.noSignalSinceMs || null,
    lowRamSinceMs: state.lowRamSinceMs || null,
    lastStoppedSafeKey: state.lastStoppedSafeKey || "",
    lastSkippedStreakKey: state.lastSkippedStreakKey || "",
    lastTestedCommitSha: state.lastTestedCommitSha || "",
    lastFailedCommitSha: state.lastFailedCommitSha || "",
    lastNoSignalAlertAtMs: state.lastNoSignalAlertAtMs || 0,
    lastLowRamAlertAtMs: state.lastLowRamAlertAtMs || 0,
    nightKey: state.nightKey || warsawDateKey(nowMs),
    triggersThisNight: Number(state.triggersThisNight || 0),
  };

  const currentNight = warsawDateKey(nowMs);
  if (prev.nightKey !== currentNight) {
    prev.nightKey = currentNight;
    prev.triggersThisNight = 0;
  }

  const reasons = [];

  // a) no_signal dłużej niż 10 min
  if (beacon && beacon.state === "no_signal") {
    if (!prev.noSignalSinceMs) prev.noSignalSinceMs = nowMs;
    const ageMs = nowMs - prev.noSignalSinceMs;
    if (ageMs >= TEN_MIN_MS && nowMs - prev.lastNoSignalAlertAtMs >= TEN_MIN_MS) {
      reasons.push({
        code: "no_signal_10m",
        summaryPl: `Brak sygnału z Forge od ${Math.round(ageMs / 60000)} min.`,
      });
      prev.lastNoSignalAlertAtMs = nowMs;
    }
  } else {
    prev.noSignalSinceMs = null;
  }

  // b) stopped_safe (bezpiecznik 3 porażek)
  if (beacon && beacon.state === "stopped_safe") {
    const stoppedKey = `${beacon.consecutiveFailures || 3}:${beacon.updatedAt || currentNight}`;
    if (prev.lastStoppedSafeKey !== stoppedKey) {
      reasons.push({
        code: "stopped_safe",
        summaryPl: `Bezpiecznik zatrzymał kolejkę (${beacon.consecutiveFailures || 3} porażki z rzędu).`,
      });
      prev.lastStoppedSafeKey = stoppedKey;
    }
  } else if (beacon && beacon.state !== "stopped_safe") {
    prev.lastStoppedSafeKey = "";
  }

  // c) 3 zadania SKIPPED_SAFE z rzędu
  const queueItems = Array.isArray(queueStatus?.queue)
    ? queueStatus.queue
    : Array.isArray(queueStatus?.recentTasks)
      ? queueStatus.recentTasks
      : Array.isArray(queueStatus?.recentHistory)
        ? queueStatus.recentHistory
        : [];
  if (queueItems.length >= 3) {
    const tail = queueItems.slice(-3);
    const allSkipped = tail.every((t) => {
      const st = String(t?.status || "").toUpperCase();
      return st === "SKIPPED_SAFE" || st === "SKIPPED";
    });
    if (allSkipped) {
      const streakKey = tail.map((t) => String(t?.id || t?.taskId || t?.title || "")).join("|");
      if (streakKey && prev.lastSkippedStreakKey !== streakKey) {
        reasons.push({
          code: "three_skipped_streak",
          summaryPl: "3 zadania z rzędu zakończone jako SKIPPED_SAFE.",
        });
        prev.lastSkippedStreakKey = streakKey;
      }
    }
  }

  // d) czerwony test po nocnym commicie
  if (nightTestFailure && nightTestFailure.sha && prev.lastFailedCommitSha !== nightTestFailure.sha) {
    reasons.push({
      code: "red_test_after_nightly_commit",
      summaryPl: `Czerwony wynik testów po nocnym commicie ${nightTestFailure.sha.slice(0, 7)}.`,
    });
    prev.lastFailedCommitSha = nightTestFailure.sha;
  }

  // e) wolny RAM poniżej progu przez 10 min
  if (ram && Number.isFinite(ram.availableMb) && Number.isFinite(ram.thresholdMb)) {
    if (ram.availableMb < ram.thresholdMb) {
      if (!prev.lowRamSinceMs) prev.lowRamSinceMs = nowMs;
      const ramAgeMs = nowMs - prev.lowRamSinceMs;
      if (ramAgeMs >= TEN_MIN_MS && nowMs - prev.lastLowRamAlertAtMs >= TEN_MIN_MS) {
        reasons.push({
          code: "low_ram_10m",
          summaryPl: `Wolny RAM (${ram.availableMb} MB) poniżej progu ${ram.thresholdMb} MB od ${Math.round(ramAgeMs / 60000)} min.`,
        });
        prev.lastLowRamAlertAtMs = nowMs;
      }
    } else {
      prev.lowRamSinceMs = null;
    }
  }

  const budgetRemaining = Math.max(0, MAX_TRIGGERS_PER_NIGHT - prev.triggersThisNight);
  const shouldTrigger = reasons.length > 0 && budgetRemaining > 0;
  if (shouldTrigger) {
    prev.triggersThisNight += 1;
  }

  return {
    shouldTrigger,
    suppressedByCap: reasons.length > 0 && budgetRemaining <= 0,
    reasons,
    budgetRemainingAfter: Math.max(0, MAX_TRIGGERS_PER_NIGHT - prev.triggersThisNight),
    nextState: prev,
  };
}

function defaultDataDir() {
  return process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || path.join(DEFAULT_REPO_ROOT, ".jarvis-forge", "guardian");
}

function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function readGitSnapshot(repoRoot) {
  try {
    const branch = execFileSync("git", ["branch", "--show-current"], { cwd: repoRoot, encoding: "utf8", timeout: 5000 }).trim();
    const statusShort = execFileSync("git", ["status", "--short"], { cwd: repoRoot, encoding: "utf8", timeout: 5000 }).trim();
    const commitsRaw = execFileSync(
      "git",
      ["log", "-n", "5", "--oneline", "--grep=chore(forge-24x7):"],
      { cwd: repoRoot, encoding: "utf8", timeout: 5000 },
    ).trim();
    const nightlyCommits = commitsRaw ? commitsRaw.split("\n").filter(Boolean) : [];
    const latestSha = nightlyCommits[0] ? nightlyCommits[0].split(" ")[0] : "";
    return { branch, statusShort, nightlyCommits, latestSha };
  } catch {
    return { branch: "", statusShort: "", nightlyCommits: [], latestSha: "" };
  }
}

async function fetchJsonWithToken(url, token, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: token ? { "X-Forge-Token": token } : {},
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function buildIncidentReportPl({ reasons, beacon, ram, git, tokenToRedact = "" }) {
  const lines = [
    "[STRAŻNIK FORGE 24/7 — INCYDENT AUTOMATYCZNY]",
    `Czas (Europe/Warsaw): ${new Date().toISOString()}`,
    `Powody: ${reasons.map((r) => `${r.code} (${r.summaryPl})`).join("; ")}`,
    `Stan Beacon: ${beacon ? `${beacon.state} — ${beacon.headlinePl} | ${beacon.doingPl}` : "brak połączenia z :3220"}`,
    `RAM: ${ram ? `${ram.availableMb}/${ram.totalMb} MB (próg ${ram.thresholdMb} MB)` : "brak danych"}`,
    `Gałąź git: ${git.branch || "nieznana"}`,
    `Ostatnie commity forge-24x7:\n${git.nightlyCommits.length ? git.nightlyCommits.join("\n") : "(brak)"}`,
    "Postępuj zgodnie z PROTOKOŁEM STRAŻNIKA: nie dotykaj .env/PROTECTED_FILES, nie osłabiaj testów, zapisz zdarzenie --agent antigravity.",
  ];
  return redactTextSafe(lines.join("\n"), tokenToRedact);
}

export async function runWatcherTick({
  repoRoot = DEFAULT_REPO_ROOT,
  dataDir = defaultDataDir(),
  eventsDir = path.join(dataDir, "events"),
  stateFile = path.join(dataDir, "watcher-state.json"),
  nowMs = Date.now(),
  dryRun = false,
  runNightlyTestCheck = false,
} = {}) {
  const connPath = path.join(repoRoot, ".jarvis-forge", "runtime", "connection.json");
  const conn = readJsonSafe(connPath, null);
  const baseUrl = conn?.url || "http://127.0.0.1:3220";
  const token = String(conn?.token || "");

  const [beacon, queueStatus] = await Promise.all([
    fetchJsonWithToken(`${baseUrl}/api/status/now`, token),
    fetchJsonWithToken(`${baseUrl}/api/nonstop-queue/status`, token),
  ]);
  const ram = readSystemRamSnapshot();
  const git = readGitSnapshot(repoRoot);
  const state = readJsonSafe(stateFile, {}) || {};

  let nightTestFailure = null;
  if (runNightlyTestCheck && git.latestSha && state.lastTestedCommitSha !== git.latestSha) {
    state.lastTestedCommitSha = git.latestSha;
    try {
      execFileSync("npm", ["run", "scan:secrets"], { cwd: repoRoot, stdio: "pipe", timeout: 30000 });
    } catch (err) {
      nightTestFailure = { sha: git.latestSha, output: String(err?.stdout || err?.message || "").slice(0, 400) };
    }
  }

  const evalRes = evaluateWatcherAnomalies({
    nowMs,
    beacon,
    queueStatus,
    ram,
    nightTestFailure,
    state,
  });

  if (evalRes.shouldTrigger) {
    const report = buildIncidentReportPl({ reasons: evalRes.reasons, beacon, ram, git, tokenToRedact: token });
    const eventRecord = {
      at: new Date(nowMs).toISOString(),
      nightKey: evalRes.nextState.nightKey,
      triggersThisNight: evalRes.nextState.triggersThisNight,
      maxPerNight: MAX_TRIGGERS_PER_NIGHT,
      reasons: evalRes.reasons,
      beaconState: beacon?.state || "offline",
      ram,
      report,
      dispatched: false,
      dispatchNote: "dry_run",
    };

    if (!dryRun) {
      try {
        execFileSync("agentapi", ["new-conversation", "--", report], { stdio: "pipe", timeout: 15000 });
        eventRecord.dispatched = true;
        eventRecord.dispatchNote = "agentapi_ok";
      } catch (err) {
        eventRecord.dispatched = false;
        eventRecord.dispatchNote = redactTextSafe(String(err?.code || err?.message || "agentapi_unavailable"), token);
      }
    }

    const eventPath = path.join(eventsDir, `incident-${nowMs}.json`);
    writeJsonAtomic(eventPath, eventRecord);
  }

  writeJsonAtomic(stateFile, {
    ...evalRes.nextState,
    lastTickAt: new Date(nowMs).toISOString(),
    lastBeaconState: beacon?.state || "offline",
    lastRamAvailableMb: ram.availableMb,
    lastThresholdMb: ram.thresholdMb,
  });

  return {
    ok: true,
    beaconState: beacon?.state || "offline",
    ram,
    ...evalRes,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const once = args.includes("--once");
  const dryRun = args.includes("--dry-run");
  const repoIdx = args.indexOf("--repo");
  const repoRoot = repoIdx >= 0 && args[repoIdx + 1] ? args[repoIdx + 1] : DEFAULT_REPO_ROOT;

  if (once) {
    const res = await runWatcherTick({ repoRoot, dryRun, runNightlyTestCheck: true });
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    return;
  }

  const loop = async () => {
    try {
      await runWatcherTick({ repoRoot, dryRun, runNightlyTestCheck: true });
    } catch {
      // watcher musi przetrwać chwilowe błędy
    }
  };
  await loop();
  setInterval(loop, DEFAULT_POLL_MS);
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  void main();
}
