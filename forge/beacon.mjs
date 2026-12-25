/**
 * JARVIS FORGE — Project Beacon: Jedno źródło prawdy o stanie pracy Forge.
 *
 * Zasila:
 *  - `GET /api/status/now` oraz `GET /api/status/stream` (SSE)
 *  - Przyklejony pasek `ForgeStatusStrip` nad każdym widokiem Forge
 *  - Mały wskaźnik w nagłówku głównego okna JARVIS (`WorkspaceStatusBar`)
 *  - Komendy głosowe („Jarvis, co robi Forge?”)
 *  - Prywatne powiadomienia Telegram (3 typy zdarzeń, domyślnie wyłączone)
 *  - Strażnika (`forge-guardian-watcher.mjs`)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicWriteFile, redactSecrets } from "./security.mjs";

const MAX_SAMPLES_PER_CATEGORY = 15;
const MIN_SAMPLES_FOR_MEDIAN = 3;
export const NO_SIGNAL_THRESHOLD_MS = 30_000;

/** Policz medianę z tablicy liczb (odporna na pojedyncze bardzo długie próby). */
export function computeMedian(values = []) {
  const nums = (Array.isArray(values) ? values : [])
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  if (nums.length % 2 === 1) return nums[mid];
  return (nums[mid - 1] + nums[mid]) / 2;
}

/** Odczytaj aktualny RAM i dysk z adaptacyjnym progiem bezpieczeństwa. */
export function readResourceGuardSnapshot(repoRoot = process.cwd(), override = {}) {
  let totalMb = Number(override.totalMb || 0);
  let availableMb = Number(override.availableMb || 0);
  if (!totalMb || !availableMb) {
    try {
      if (process.platform === "linux" && fs.existsSync("/proc/meminfo")) {
        const raw = fs.readFileSync("/proc/meminfo", "utf8");
        const mTot = raw.match(/^MemTotal:\s+(\d+)\s+kB/m);
        const mAvail = raw.match(/^MemAvailable:\s+(\d+)\s+kB/m);
        if (mTot) totalMb = Math.floor(Number(mTot[1]) / 1024);
        if (mAvail) availableMb = Math.floor(Number(mAvail[1]) / 1024);
      } else {
        totalMb = Math.floor(os.totalmem() / (1024 * 1024));
        availableMb = Math.floor(os.freemem() / (1024 * 1024));
      }
    } catch {
      totalMb = Math.floor(os.totalmem() / (1024 * 1024));
      availableMb = Math.floor(os.freemem() / (1024 * 1024));
    }
  }
  const defaultThresholdMb = totalMb >= 6000
    ? 1536
    : Math.min(1536, Math.max(450, Math.round(totalMb * 0.16)));
  const thresholdMb = Number.isFinite(Number(override.minAvailableRamMb)) && Number(override.minAvailableRamMb) > 0
    ? Number(override.minAvailableRamMb)
    : defaultThresholdMb;

  let freeDiskMb = Number(override.freeDiskMb || 0);
  if (!freeDiskMb && typeof fs.statfsSync === "function") {
    try {
      const st = fs.statfsSync(repoRoot);
      freeDiskMb = Math.floor((Number(st.bavail) * Number(st.bsize)) / (1024 * 1024));
    } catch {
      freeDiskMb = 0;
    }
  }
  const minFreeDiskMb = Number.isFinite(Number(override.minFreeDiskMb)) && Number(override.minFreeDiskMb) > 0
    ? Number(override.minFreeDiskMb)
    : 1024;
  const ramOk = availableMb >= thresholdMb;
  const diskOk = freeDiskMb === 0 || freeDiskMb >= minFreeDiskMb;
  const usedPct = totalMb > 0 ? Math.max(0, Math.min(100, Math.round(((totalMb - availableMb) / totalMb) * 100))) : 0;

  return {
    totalMb,
    availableMb,
    usedPct,
    thresholdMb,
    freeDiskMb: freeDiskMb || null,
    minFreeDiskMb,
    ramOk,
    diskOk,
    ok: ramOk && diskOk,
    labelPl: ramOk
      ? (diskOk ? `RAM OK (${usedPct}%)` : `Mało miejsca na dysku (${freeDiskMb} MB)`)
      : `Mało RAM (${availableMb} MB < ${thresholdMb} MB)`,
  };
}

/** Sformatuj godzinę HH:MM w strefie Europe/Warsaw (z obsługą DST). */
export function formatWarsawClockHHMM(epochMs) {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return null;
  try {
    const fmt = new Intl.DateTimeFormat("pl-PL", {
      timeZone: "Europe/Warsaw",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    });
    const parts = {};
    for (const p of fmt.formatToParts(new Date(epochMs))) {
      if (p.type !== "literal") parts[p.type] = p.value;
    }
    const hh = parts.hour === "24" ? "00" : String(parts.hour || "00").padStart(2, "0");
    const mm = String(parts.minute || "00").padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return new Date(epochMs).toISOString().slice(11, 16);
  }
}

/** Trwały rejestr czasów zadań do obliczania uczciwego ETA z MEDIANY. */
export function createBeaconEtaStore(repoRoot, storagePath = null) {
  const filePath = storagePath || path.join(path.resolve(repoRoot), ".jarvis-forge", "beacon-eta.json");
  let samplesByCategory = {};
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed.samplesByCategory === "object" && parsed.samplesByCategory) {
        samplesByCategory = parsed.samplesByCategory;
      }
    }
  } catch {
    samplesByCategory = {};
  }

  const persist = () => {
    try {
      atomicWriteFile(
        filePath,
        JSON.stringify({ schemaVersion: 1, updatedAt: new Date().toISOString(), samplesByCategory }, null, 2) + "\n",
        { mode: 0o600 },
      );
    } catch { /* ignore */ }
  };

  function recordCategoryDuration(category, durationSec) {
    const sec = Math.round(Number(durationSec));
    if (!Number.isFinite(sec) || sec <= 0 || sec > 7200) return;
    const key = String(category || "default").trim().toLowerCase() || "default";
    const list = Array.isArray(samplesByCategory[key]) ? samplesByCategory[key] : [];
    list.push(sec);
    samplesByCategory[key] = list.slice(-MAX_SAMPLES_PER_CATEGORY);
    persist();
  }

  function getCategorySamples(category) {
    const key = String(category || "default").trim().toLowerCase() || "default";
    return Array.isArray(samplesByCategory[key]) ? [...samplesByCategory[key]] : [];
  }

  function estimateBeaconEta({
    category = "default",
    remainingTasksCount = 0,
    stepElapsedSec = 0,
    quotaWaitSec = 0,
    nowMs = Date.now(),
  } = {}) {
    const samples = getCategorySamples(category);
    if (samples.length < MIN_SAMPLES_FOR_MEDIAN) {
      return {
        taskSec: null,
        queueSec: null,
        finishAtLocal: null,
        basis: `uczę się tempa (${samples.length}/${MIN_SAMPLES_FOR_MEDIAN} próbek tej kategorii)`,
        certainty: "Brak danych",
      };
    }
    const med = computeMedian(samples);
    const remTaskBase = Math.max(15, Math.round(med - Math.max(0, Number(stepElapsedSec) || 0)));
    const taskSec = {
      low: Math.max(15, Math.round(remTaskBase * 0.8)),
      high: Math.max(30, Math.round(remTaskBase * 1.25)),
    };
    const otherTasks = Math.max(0, Number(remainingTasksCount) || 0);
    const safeQuotaWait = Math.max(0, Number(quotaWaitSec) || 0);
    const queueLow = taskSec.low + Math.round(otherTasks * med * 0.8) + safeQuotaWait;
    const queueHigh = taskSec.high + Math.round(otherTasks * med * 1.25) + safeQuotaWait;
    const queueMidMs = Math.round(((queueLow + queueHigh) / 2) * 1000);
    return {
      taskSec,
      queueSec: { low: queueLow, high: queueHigh },
      finishAtLocal: formatWarsawClockHHMM(nowMs + queueMidMs),
      basis: `mediana ${samples.length} ostatnich zadań tej kategorii`,
      certainty: "Szacowane",
    };
  }

  return { filePath, recordCategoryDuration, getCategorySamples, estimateBeaconEta };
}

function phaseToHumanStep(phase = "") {
  const p = String(phase || "").toLowerCase();
  if (p === "scouting" || p === "scout" || p === "queued") return 1;
  if (p === "planning" || p === "plan") return 2;
  if (p === "executing" || p === "debugging" || p === "edit") return 3;
  if (p === "verifying" || p === "reviewing" || p === "verify") return 4;
  if (p === "completed" || p === "ready_to_apply") return 5;
  return 1;
}

function mapCertaintyPl(reliability = "") {
  if (reliability === "POTWIERDZONA") return "Pewne (z serwera)";
  if (reliability === "SZACOWANA") return "Szacowane";
  return "Brak danych";
}

/**
 * Zbuduj jednolity, uczciwy obiekt stanu FORGE BEACON (`GET /api/status/now`).
 */
export function buildForgeBeaconStatus({
  repoRoot = process.cwd(),
  queueStatus = null,
  activeRun = null,
  hudSnapshot = null,
  etaStore = null,
  ramGuardOverride = {},
  nowMs = Date.now(),
} = {}) {
  const ramGuard = readResourceGuardSnapshot(repoRoot, ramGuardOverride);
  const counts = queueStatus?.counts || {};
  const completed = Number(counts.completed ?? counts.COMPLETED ?? 0);
  const waitingApply = Number(counts.readyToApply ?? counts.READY_TO_APPLY ?? 0);
  const pending = Number(counts.pending ?? counts.PENDING ?? 0);
  const waitingQuota = Number(counts.waitingQuota ?? counts.WAITING_FOR_QUOTA ?? 0);
  const skipped = Number(counts.skippedSafe ?? counts.SKIPPED_SAFE ?? 0);
  const runningCount = Number(counts.running ?? counts.RUNNING ?? 0);
  const summed = completed + waitingApply + pending + waitingQuota + skipped + runningCount;
  const total = Math.max(Number(counts.total ?? counts.TOTAL ?? 0), summed, 0);
  const queuePct = total > 0 ? Math.max(0, Math.min(100, Math.round(((completed + waitingApply) / total) * 100))) : 0;

  const live = queueStatus?.liveActivity || null;
  const heartbeatAt = live?.heartbeatAt || activeRun?.updatedAt || queueStatus?.updatedAt || null;
  const heartbeatMs = heartbeatAt ? Date.parse(heartbeatAt) : 0;
  const heartbeatAgeSec = heartbeatMs > 0 ? Math.max(0, Math.floor((nowMs - heartbeatMs) / 1000)) : null;

  const qState = String(queueStatus?.queueState || "IDLE").toUpperCase();
  const isWorking = qState === "RUNNING" || Boolean(activeRun && ["scouting", "planning", "executing", "verifying", "debugging", "reviewing"].includes(activeRun.status));

  let state = "paused";
  let headlinePl = "WSTRZYMANA PRZEZ CIEBIE";
  let doingPl = "Kolejka jest gotowa — możesz ją włączyć lub zlecić własne zadanie.";

  if (qState === "STOPPED_SAFE") {
    state = "stopped_safe";
    headlinePl = "ZATRZYMANO BEZPIECZNIE";
    doingPl = queueStatus?.stoppedSafeReasonPl || "Bezpiecznik zatrzymał kolejkę po 3 porażkach z rzędu.";
  } else if (qState === "WAITING_FOR_FREE_QUOTA") {
    state = "waiting_quota";
    headlinePl = "CZEKA NA ODNOWIENIE LIMITU";
    doingPl = queueStatus?.lastQuotaReason || "Praca i kopia robocza są zapisane — wznowi się sama po odnowieniu limitu.";
  } else if (qState === "PAUSED_LOW_RESOURCES") {
    state = "paused";
    headlinePl = "WSTRZYMANO (MAŁO ZASOBÓW)";
    doingPl = queueStatus?.lastResourceReasonPl || ramGuard.labelPl;
  } else if (isWorking) {
    if (live?.noSignal || (heartbeatMs > 0 && nowMs - heartbeatMs > NO_SIGNAL_THRESHOLD_MS)) {
      state = "no_signal";
      headlinePl = "BRAK SYGNAŁU — sprawdzam";
      doingPl = `Brak odpowiedzi procesu od ${heartbeatAgeSec ?? 30} s — strażnik kontroluje krok.`;
    } else {
      state = "working";
      headlinePl = "FORGE PRACUJE";
      doingPl = String(live?.stepLabelPl || activeRun?.currentAction || "Wykonuję kolejny krok w bezpiecznej kopii roboczej.").slice(0, 180);
    }
  } else if (qState === "ERROR") {
    state = "error";
    headlinePl = "WYMAGA UWAGI";
    doingPl = String(queueStatus?.lastSummary || "Wystąpił problem — sprawdź szczegóły.");
  } else if (total > 0 && pending === 0 && runningCount === 0) {
    state = "done";
    headlinePl = "KOLEJKA UKOŃCZONA";
    doingPl = waitingApply > 0
      ? `Wszystkie zadania zakończone · ${waitingApply} czeka na Twój klik w Poczekalni.`
      : "Wszystkie zaplanowane zadania zostały wykonane.";
  } else if (qState === "IDLE" || qState === "YIELDING_TO_USER") {
    state = "paused";
    headlinePl = qState === "YIELDING_TO_USER" ? "USTĘPUJE TOBIE" : "GOTOWY DO PRACY";
    doingPl = qState === "YIELDING_TO_USER"
      ? "Autonomia w tle ustępuje pierwszeństwa Twojemu bieżącemu zadaniu."
      : (pending > 0 ? `Czeka ${pending} zadań w kolejce (${waitingApply} w Poczekalni).` : "Brak oczekujących zadań.");
  }

  const currentTask = queueStatus?.currentTask || null;
  const step = isWorking
    ? phaseToHumanStep(live?.phase || activeRun?.status || "executing")
    : (state === "done" ? 5 : 0);
  const stepsTotal = 5;
  const taskPct = isWorking
    ? Math.max(10, Math.min(100, Number(activeRun?.progressPct || step * 20)))
    : (state === "done" ? 100 : 0);

  const quotaWaitSec = state === "waiting_quota" && queueStatus?.nextQuotaResumeAt
    ? Math.max(0, Math.ceil((Date.parse(queueStatus.nextQuotaResumeAt) - nowMs) / 1000))
    : 0;
  const activeCategory = currentTask?.category || "default";
  const eta = etaStore
    ? etaStore.estimateBeaconEta({
      category: activeCategory,
      remainingTasksCount: Math.max(0, pending + runningCount - (isWorking ? 1 : 0)),
      stepElapsedSec: Number(live?.elapsedSec || 0),
      quotaWaitSec,
      nowMs,
    })
    : {
      taskSec: null,
      queueSec: null,
      finishAtLocal: null,
      basis: "uczę się tempa (brak zapisanych pomiarów)",
      certainty: "Brak danych",
    };

  const pf = hudSnapshot?.primaryFuel || null;
  const quotaResetAtLocal = pf?.warsawReset?.warsawClockPl && pf.warsawReset.warsawClockPl !== "—"
    ? pf.warsawReset.warsawClockPl
    : (queueStatus?.nextQuotaResumeAt ? formatWarsawClockHHMM(Date.parse(queueStatus.nextQuotaResumeAt)) : null);

  const needsYouCount = waitingApply + (state === "stopped_safe" ? 1 : 0);
  const needsYouReasonPl = state === "stopped_safe"
    ? "Bezpiecznik zatrzymał kolejkę — sprawdź i wznów"
    : (waitingApply > 0 ? `${waitingApply} ${waitingApply === 1 ? "zmiana czeka" : "zmian czeka"} na Twój klik` : "Nic nie wymaga Twojej decyzji");

  const costNum = Number(hudSnapshot?.sessionCostPln || 0);
  const costPl = `${costNum.toFixed(2).replace(".", ",")} zł`;

  return {
    state,
    headlinePl,
    doingPl,
    task: {
      index: total > 0 ? Math.min(total, completed + waitingApply + (isWorking ? 1 : 0)) : 0,
      total,
      titlePl: currentTask?.title || activeRun?.goal || live?.title || "Brak aktywnego zadania",
      step,
      stepsTotal,
    },
    progress: {
      taskPct,
      queuePct,
    },
    eta,
    heartbeatAt,
    heartbeatAgeSec,
    engine: {
      namePl: String(live?.activeModel || hudSnapshot?.activeModel || "Ollama (0 zł)"),
      costPl,
    },
    quota: {
      pct: pf?.remainingPct ?? null,
      certainty: mapCertaintyPl(pf?.reliability || ""),
      resetAtLocal: quotaResetAtLocal,
    },
    needsYou: {
      count: needsYouCount,
      reasonPl: needsYouReasonPl,
    },
    consecutiveFailures: Number(queueStatus?.consecutiveFailures || 0),
    ramGuard,
    counts: { completed, waitingApply, pending, skipped, running: runningCount, total },
  };
}

/**
 * Czysty generator 10-liniowego Raportu Porannego po polsku (używany przez M7, Telegram i Strażnika).
 * Twardo redaguje sekrety i nie wypisuje prywatnych ścieżek użytkownika.
 */
export function buildForgeMorningReportPl(beacon, stats = {}) {
  const safe = (v) => String(redactSecrets(String(v || "")).text || "")
    .replace(/\/home\/[^\s"'`]+/g, "<katalog>")
    .replace(/[A-Za-z]:\\[^\s"'`]+/g, "<katalog>")
    .trim();
  const applied = Number(stats.appliedCount ?? beacon?.counts?.completed ?? 0);
  const waiting = Number(stats.waitingCount ?? beacon?.counts?.waitingApply ?? 0);
  const reverted = Number(stats.revertedCount ?? 0);
  const costPl = safe(beacon?.engine?.costPl || "0,00 zł");
  const lines = [
    `Raport Forge: ${safe(beacon?.headlinePl || "GOTOWY DO PRACY")}`,
    `Zrobione: ${applied} zmian potwierdzonych testami`,
    `Czeka na klik (Poczekalnia): ${waiting}`,
    `Cofnięte: ${reverted}${stats.revertReasonPl ? ` (${safe(stats.revertReasonPl).slice(0, 80)})` : ""}`,
    `Stan: ${safe(beacon?.doingPl || "Brak uwag").slice(0, 120)}`,
    `Koszt sesji: ${costPl}`,
    `Bezpiecznik: ${Number(beacon?.consecutiveFailures || 0)}/3 porażek z rzędu`,
    `Zasoby: ${safe(beacon?.ramGuard?.labelPl || "Brak danych")}`,
  ];
  return lines.slice(0, 10).join("\n");
}
