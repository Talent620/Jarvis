/**
 * JARVIS FORGE — Project Omega 2147: Neural Fuel Quota Engine (SQLite WAL + Atomowa Rezerwacja + DST Engine).
 *
 * Gwarancje:
 * - Trwałe przechowywanie w SQLite WAL (`node:sqlite`, zero nowych zależności, `0o600`, JSON fallback):
 *   przeżywa restart `:3220` wraz z cooldownami `429`, zużyciem Cloudflare Neurons, licznikami RPD i przełącznikami.
 * - Rozdzielne wymiary (NIGDY nie sumujemy nieporównywalnych jednostek!):
 *   RPM / TPM (oddech chwilowy w sekundach) vs RPD / TPD / Neurons / monthlyCalls / USD / PLN (zbiornik dobowy).
 * - Obowiązkowa etykieta wiarygodności przy każdej metryce:
 *   `POTWIERDZONA` | `SZACOWANA` | `NIEZNANA` | `NIEAKTUALNA` (ZERO zmyślonych procentów!).
 * - Dokładny silnik czasu resetu DST (`Intl.DateTimeFormat`) dla `Europe/Warsaw`, `UTC` i `America/Los_Angeles`
 *   (obsługuje lukę zmiany czasu US vs UE w marcu i listopadzie!).
 * - Atomowa rezerwacja `acquireQuotaLease()` chroni przed wyścigiem równoległych subagentów o ostatni request.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { atomicWriteFile } from "./security.mjs";
import { getProviderEconomyMeta } from "./provider-registry.mjs";

const require = createRequire(import.meta.url);
let DatabaseSyncClass = null;
try {
  const sqliteMod = require("node:sqlite");
  DatabaseSyncClass = sqliteMod?.DatabaseSync || null;
} catch {
  DatabaseSyncClass = null;
}

export const RELIABILITY_LABELS = Object.freeze({
  CONFIRMED: "POTWIERDZONA",
  ESTIMATED: "SZACOWANA",
  UNKNOWN: "NIEZNANA",
  STALE: "NIEAKTUALNA",
});

const MOMENTARY_TTL_MS = 90_000;
const DAILY_TTL_MS = 24 * 3600_000;
const DEFAULT_LEASE_TTL_MS = 120_000;
const DEAD_MODEL_TTL_MS = 6 * 3600_000;

function readZoneParts(ms, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const map = {};
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type !== "literal") map[part.type] = Number(part.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

function getZoneOffsetMs(utcMs, timeZone) {
  const p = readZoneParts(utcMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - utcMs;
}

/**
 * Wyznacz dokładny znacznik czasu (epoch ms) następnej północy `00:00:00` w podanej strefie IANA.
 * Poprawnie obsługuje DST (CET/CEST w `Europe/Warsaw`, PST/PDT w `America/Los_Angeles` i lukę US/UE!).
 */
export function computeNextZoneMidnightMs(nowMs = Date.now(), timeZone = "UTC") {
  if (timeZone === "UTC") {
    const d = new Date(nowMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  }
  const p = readZoneParts(nowMs, timeZone);
  // Następny dzień lokalny o 00:00:00
  const approxUtc = Date.UTC(p.year, p.month - 1, p.day + 1, 0, 0, 0, 0);
  let offset = getZoneOffsetMs(approxUtc, timeZone);
  let targetUtc = approxUtc - offset;
  // Dwuetapowa korekta dla nocy zmiany czasu (DST transition)
  const verifyOffset = getZoneOffsetMs(targetUtc, timeZone);
  if (verifyOffset !== offset) {
    targetUtc = approxUtc - verifyOffset;
  }
  if (targetUtc <= nowMs) {
    const nextApprox = Date.UTC(p.year, p.month - 1, p.day + 2, 0, 0, 0, 0);
    const nextOff = getZoneOffsetMs(nextApprox, timeZone);
    targetUtc = nextApprox - nextOff;
  }
  return targetUtc;
}

/** Wyznacz pierwszy dzień następnego miesiąca o 00:00 UTC. */
export function computeNextMonthUtcMs(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0);
}

/** Formatuj zegar resetu w czasie `Europe/Warsaw` z dokładnym odlicznikiem i obsługą DST. */
export function formatResetCountdownWarsaw(resetAtMs, nowMs = Date.now()) {
  if (!Number.isFinite(resetAtMs) || resetAtMs <= 0) {
    return { remainingSec: null, countdownPl: "—", warsawClockPl: "—", fullLabelPl: "Brak danych resetu" };
  }
  const remainingSec = Math.max(0, Math.ceil((resetAtMs - nowMs) / 1000));
  const days = Math.floor(remainingSec / 86400);
  const hours = Math.floor((remainingSec % 86400) / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  let countdownPl;
  if (remainingSec <= 0) countdownPl = "teraz";
  else if (days > 0) countdownPl = `${days}d ${String(hours).padStart(2, "0")}h`;
  else if (hours > 0) countdownPl = `${String(hours).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m`;
  else if (mins > 0) countdownPl = `${mins}m ${String(secs).padStart(2, "0")}s`;
  else countdownPl = `${secs}s`;

  const wp = readZoneParts(resetAtMs, "Europe/Warsaw");
  const warsawClockPl = `${String(wp.hour).padStart(2, "0")}:${String(wp.minute).padStart(2, "0")}`;
  return {
    remainingSec,
    countdownPl,
    warsawClockPl,
    fullLabelPl: remainingSec <= 0 ? `Odnawianie (${warsawClockPl})` : `Reset za ${countdownPl} • ${warsawClockPl}`,
  };
}

/** Wylicz etykietę okna resetu w strefie `Europe/Warsaw` dynamicznie pod aktualny DST! */
export function getDstAwareResetWindowLabelPl(providerId, keyPoolSize = 1, nowMs = Date.now()) {
  const pid = String(providerId || "").toLowerCase();
  if (pid === "ollama") return "Brak limitu (lokalnie / LAN, 0,00 PLN)";
  const meta = getProviderEconomyMeta(pid);
  if (pid === "nvidia") {
    return `Okno kroczące 60 s (~${Math.max(1, keyPoolSize) * 40} req/min dla ×${Math.max(1, keyPoolSize)})`;
  }
  if (pid === "cohere") {
    return "Trial: 20 RPM / ~1000 req/mies. (reset miesięczny 00:00 UTC)";
  }
  if (pid === "gemini") {
    const reset = formatResetCountdownWarsaw(computeNextZoneMidnightMs(nowMs, "America/Los_Angeles"), nowMs);
    return `RPM co 60 s · reset dzienny RPD o ${reset.warsawClockPl} PL (00:00 PT, za ${reset.countdownPl})`;
  }
  if (pid === "groq") {
    const reset = formatResetCountdownWarsaw(computeNextZoneMidnightMs(nowMs, "UTC"), nowMs);
    return `RPM/TPM co 60 s · reset dzienny o ${reset.warsawClockPl} PL (00:00 UTC, za ${reset.countdownPl})`;
  }
  if (pid === "openrouter") {
    const reset = formatResetCountdownWarsaw(computeNextZoneMidnightMs(nowMs, "UTC"), nowMs);
    return `20 RPM · reset dzienny :free o ${reset.warsawClockPl} PL (00:00 UTC, za ${reset.countdownPl})`;
  }
  if (pid === "cloudflare") {
    const reset = formatResetCountdownWarsaw(computeNextZoneMidnightMs(nowMs, "UTC"), nowMs);
    return `10 000 Neurons/dzień · reset o ${reset.warsawClockPl} PL (00:00 UTC, za ${reset.countdownPl})`;
  }
  if (meta?.resetStrategy === "utc_midnight") {
    const reset = formatResetCountdownWarsaw(computeNextZoneMidnightMs(nowMs, "UTC"), nowMs);
    return `Reset dobowy o ${reset.warsawClockPl} PL (00:00 UTC, za ${reset.countdownPl})`;
  }
  if (meta?.resetStrategy === "rolling_60s") {
    return "Okno limitów odnawia się krocząco co 60 s";
  }
  return "Okno limitów odnawia się automatycznie";
}

function toNumOrNull(val) {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseIsoOrSecondsToMs(raw, nowMs) {
  if (raw === undefined || raw === null || raw === "") return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 1_000_000_000_000) return Math.round(n);
    if (n > 1_000_000_000) return Math.round(n * 1000);
    return nowMs + Math.round(n * 1000);
  }
  const iso = Date.parse(s);
  if (Number.isFinite(iso)) return iso;
  // format Go duration np. "1m12s", "450ms"
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let total = 0;
  let matched = false;
  let m;
  while ((m = re.exec(s)) !== null) {
    matched = true;
    const v = Number(m[1]);
    const u = m[2].toLowerCase();
    if (u === "h") total += v * 3_600_000;
    else if (u === "m") total += v * 60_000;
    else if (u === "s") total += v * 1000;
    else if (u === "ms") total += v;
  }
  return matched ? nowMs + Math.round(total) : null;
}

function emptyProviderRow(providerId, nowMs = Date.now()) {
  const dayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const monthUtc = dayUtc.slice(0, 7);
  return {
    providerId,
    enabled: true,
    pinned: false,
    dayKey: dayUtc,
    monthKey: monthUtc,
    cooldownUntilMs: 0,
    cooldownReason: null,
    isDailyCooldown: false,
    // Wymiar chwilowy (oddech w sekundach)
    rpmLimit: null,
    rpmRemaining: null,
    rpmResetAtMs: null,
    rpmReliability: RELIABILITY_LABELS.UNKNOWN,
    rpmUpdatedAtMs: 0,
    tpmLimit: null,
    tpmRemaining: null,
    tpmResetAtMs: null,
    inputTpmRemaining: null,
    outputTpmRemaining: null,
    tpmReliability: RELIABILITY_LABELS.UNKNOWN,
    tpmUpdatedAtMs: 0,
    // Wymiar dobowy / miesięczny (zbiornik w godzinach/dniach)
    rpdLimit: null,
    rpdRemaining: null,
    rpdResetAtMs: null,
    rpdReliability: RELIABILITY_LABELS.UNKNOWN,
    tpdLimit: null,
    tpdRemaining: null,
    tpdResetAtMs: null,
    neuronsUsed: 0,
    neuronsLimit: providerId === "cloudflare" ? 10_000 : null,
    monthlyCallsUsed: 0,
    monthlyCallsLimit: providerId === "cohere" ? 1000 : null,
    creditBalanceUsd: null,
    sessionCalls: 0,
    sessionSuccesses: 0,
    sessionRateLimits: 0,
    sessionTokensIn: 0,
    sessionTokensOut: 0,
    sessionCostPln: 0,
    dailyCallsCount: 0,
    lastModel: null,
    lastCallAtMs: 0,
    lastHeadersJson: null,
    deadModelsJson: "{}",
    updatedAtMs: nowMs,
  };
}

function defaultQuotaDbPath() {
  if (process.env.FORGE_QUOTA_DB_PATH) return process.env.FORGE_QUOTA_DB_PATH;
  if (process.env.VITEST) return ":memory:";
  return path.join(os.homedir(), ".config", "jarvis-ai-assistant", "jarvis-forge", "quota.sqlite");
}

function rowDayKey(providerId, nowMs) {
  const meta = getProviderEconomyMeta(providerId);
  const tz = meta?.resetTimeZone || "UTC";
  if (tz === "UTC") return new Date(nowMs).toISOString().slice(0, 10);
  const p = readZoneParts(nowMs, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * Utwórz trwały silnik limitów Neural Fuel Quota Engine.
 */
export function createQuotaEngine({ dbPath = defaultQuotaDbPath(), jsonFallbackPath = null } = {}) {
  const isMemory = dbPath === ":memory:";
  const resolvedDbPath = isMemory ? ":memory:" : path.resolve(dbPath);
  const fallbackFile = jsonFallbackPath || (isMemory ? null : `${resolvedDbPath}.fallback.json`);

  let db = null;
  let storageKind = "memory";
  const cache = new Map(); // providerId -> row
  const inFlightLeases = new Map(); // leaseId -> { leaseId, providerId, modelId, reqs, tokens, neurons, expiresAtMs }

  const initSqlite = () => {
    if (!DatabaseSyncClass) return false;
    try {
      if (!isMemory) {
        fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true, mode: 0o700 });
      }
      db = new DatabaseSyncClass(resolvedDbPath);
      if (!isMemory) {
        try { db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;"); } catch { /* ignore */ }
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS quota_state (
          provider_id TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          updated_at_ms INTEGER NOT NULL
        );
      `);
      if (!isMemory && process.platform !== "win32" && fs.existsSync(resolvedDbPath)) {
        try { fs.chmodSync(resolvedDbPath, 0o600); } catch { /* ignore */ }
      }
      const rows = db.prepare("SELECT provider_id, payload_json FROM quota_state").all();
      for (const r of rows) {
        try {
          const parsed = JSON.parse(r.payload_json);
          if (parsed && typeof parsed === "object") {
            cache.set(r.provider_id, { ...emptyProviderRow(r.provider_id), ...parsed });
          }
        } catch { /* ignore malformed row */ }
      }
      storageKind = isMemory ? "sqlite_memory" : "sqlite_wal";
      return true;
    } catch {
      db = null;
      return false;
    }
  };

  const initJsonFallback = () => {
    if (!fallbackFile) {
      storageKind = "memory";
      return;
    }
    try {
      if (fs.existsSync(fallbackFile)) {
        const parsed = JSON.parse(fs.readFileSync(fallbackFile, "utf8"));
        if (parsed && typeof parsed === "object") {
          for (const [pid, row] of Object.entries(parsed)) {
            cache.set(pid, { ...emptyProviderRow(pid), ...row });
          }
        }
      }
      storageKind = "json_fallback";
    } catch {
      storageKind = "json_fallback";
    }
  };

  if (!initSqlite()) initJsonFallback();

  const persistProvider = (row) => {
    row.updatedAtMs = Date.now();
    cache.set(row.providerId, row);
    if (db) {
      try {
        db.prepare(`
          INSERT INTO quota_state (provider_id, payload_json, updated_at_ms)
          VALUES (?, ?, ?)
          ON CONFLICT(provider_id) DO UPDATE SET
            payload_json = excluded.payload_json,
            updated_at_ms = excluded.updated_at_ms
        `).run(row.providerId, JSON.stringify(row), row.updatedAtMs);
        return;
      } catch { /* fallback below */ }
    }
    if (fallbackFile) {
      try {
        const all = Object.fromEntries(cache.entries());
        atomicWriteFile(fallbackFile, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
      } catch { /* ignore */ }
    }
  };

  const rollWindowsIfNeeded = (row, nowMs) => {
    let changed = false;
    const curDay = rowDayKey(row.providerId, nowMs);
    if (row.dayKey !== curDay) {
      row.dayKey = curDay;
      row.dailyCallsCount = 0;
      row.neuronsUsed = 0;
      if (row.rpdLimit !== null && row.rpdReliability !== RELIABILITY_LABELS.CONFIRMED) {
        row.rpdRemaining = row.rpdLimit;
      } else if (row.rpdResetAtMs && nowMs >= row.rpdResetAtMs) {
        row.rpdRemaining = row.rpdLimit;
        row.rpdReliability = row.rpdLimit !== null ? RELIABILITY_LABELS.ESTIMATED : RELIABILITY_LABELS.UNKNOWN;
      }
      if (row.isDailyCooldown && row.cooldownUntilMs && nowMs >= row.cooldownUntilMs) {
        row.cooldownUntilMs = 0;
        row.isDailyCooldown = false;
        row.cooldownReason = null;
      }
      changed = true;
    }
    const curMonth = new Date(nowMs).toISOString().slice(0, 7);
    if (row.monthKey !== curMonth) {
      row.monthKey = curMonth;
      row.monthlyCallsUsed = 0;
      changed = true;
    }
    if (row.cooldownUntilMs > 0 && nowMs >= row.cooldownUntilMs) {
      row.cooldownUntilMs = 0;
      row.isDailyCooldown = false;
      row.cooldownReason = null;
      changed = true;
    }
    if (changed) persistProvider(row);
    return row;
  };

  const getRow = (providerId, nowMs = Date.now()) => {
    const pid = String(providerId || "").toLowerCase();
    let row = cache.get(pid);
    if (!row) {
      row = emptyProviderRow(pid, nowMs);
      cache.set(pid, row);
    }
    return rollWindowsIfNeeded(row, nowMs);
  };

  const pruneExpiredLeases = (nowMs = Date.now()) => {
    for (const [id, lease] of inFlightLeases.entries()) {
      if (nowMs >= lease.expiresAtMs) inFlightLeases.delete(id);
    }
  };

  const getInFlightTotals = (providerId, nowMs = Date.now()) => {
    pruneExpiredLeases(nowMs);
    let reqs = 0;
    let tokens = 0;
    let neurons = 0;
    let count = 0;
    for (const l of inFlightLeases.values()) {
      if (l.providerId === providerId) {
        count += 1;
        reqs += l.reqs;
        tokens += l.tokens;
        neurons += l.neurons;
      }
    }
    return { count, reqs, tokens, neurons };
  };

  /** Atomowo zarezerwuj slot zapytania in-flight (zapobiega wyścigowi równoległych subagentów). */
  function acquireQuotaLease({
    providerId,
    modelId = null,
    estimatedRequests = 1,
    estimatedTokens = 1200,
    estimatedNeurons = 0,
    leaseTtlMs = DEFAULT_LEASE_TTL_MS,
    nowMs = Date.now(),
  } = {}) {
    const pid = String(providerId || "").toLowerCase();
    if (!pid) return { ok: false, reason: "INVALID_PROVIDER" };
    const row = getRow(pid, nowMs);
    if (!row.enabled) {
      return { ok: false, reason: "PROVIDER_DISABLED", providerId: pid };
    }
    if (row.cooldownUntilMs > nowMs) {
      return { ok: false, reason: "COOLDOWN_ACTIVE", providerId: pid, retryAtMs: row.cooldownUntilMs };
    }
    const inflight = getInFlightTotals(pid, nowMs);

    // Chwilowy limit RPM (tylko jeśli odczyt jest świeży — nie starszy niż MOMENTARY_TTL_MS lub reset nie minął)
    const rpmFresh = row.rpmRemaining !== null && (
      (row.rpmResetAtMs && nowMs < row.rpmResetAtMs) ||
      (row.rpmUpdatedAtMs > 0 && nowMs - row.rpmUpdatedAtMs < MOMENTARY_TTL_MS)
    );
    if (rpmFresh && row.rpmRemaining - inflight.reqs < estimatedRequests) {
      return {
        ok: false,
        reason: inflight.reqs > 0 ? "IN_FLIGHT_QUOTA_RESERVED" : "RPM_EXHAUSTED",
        providerId: pid,
        dimension: "rpm",
        retryAtMs: row.rpmResetAtMs || (nowMs + 15_000),
      };
    }

    // Chwilowy limit TPM
    const tpmFresh = row.tpmRemaining !== null && (
      (row.tpmResetAtMs && nowMs < row.tpmResetAtMs) ||
      (row.tpmUpdatedAtMs > 0 && nowMs - row.tpmUpdatedAtMs < MOMENTARY_TTL_MS)
    );
    if (tpmFresh && row.tpmRemaining - inflight.tokens < estimatedTokens && estimatedTokens > 0) {
      return {
        ok: false,
        reason: inflight.tokens > 0 ? "IN_FLIGHT_QUOTA_RESERVED" : "TPM_EXHAUSTED",
        providerId: pid,
        dimension: "tpm",
        retryAtMs: row.tpmResetAtMs || (nowMs + 15_000),
      };
    }

    // Dobowy limit RPD
    if (row.rpdRemaining !== null && row.rpdRemaining - inflight.reqs < estimatedRequests) {
      const meta = getProviderEconomyMeta(pid);
      return {
        ok: false,
        reason: inflight.reqs > 0 ? "IN_FLIGHT_QUOTA_RESERVED" : "RPD_EXHAUSTED",
        providerId: pid,
        dimension: "rpd",
        retryAtMs: row.rpdResetAtMs || computeNextZoneMidnightMs(nowMs, meta?.resetTimeZone || "UTC"),
      };
    }

    // Cloudflare Neurons (twardy bezpiecznik przed przekroczeniem darmowej kwoty)
    if (row.neuronsLimit !== null && estimatedNeurons >= 0) {
      const projected = row.neuronsUsed + inflight.neurons + Math.max(0, estimatedNeurons);
      if (projected > row.neuronsLimit) {
        return {
          ok: false,
          reason: inflight.neurons > 0 ? "IN_FLIGHT_QUOTA_RESERVED" : "NEURONS_EXHAUSTED",
          providerId: pid,
          dimension: "neurons",
          retryAtMs: computeNextZoneMidnightMs(nowMs, "UTC"),
        };
      }
    }

    const leaseId = `qlease_${pid}_${crypto.randomBytes(6).toString("hex")}`;
    inFlightLeases.set(leaseId, {
      leaseId,
      providerId: pid,
      modelId,
      reqs: Math.max(1, Number(estimatedRequests) || 1),
      tokens: Math.max(0, Number(estimatedTokens) || 0),
      neurons: Math.max(0, Number(estimatedNeurons) || 0),
      expiresAtMs: nowMs + Math.max(5_000, leaseTtlMs),
    });
    return { ok: true, leaseId, providerId: pid };
  }

  /** Zwolnij lease i rozlicz rzeczywiste zużycie + nagłówki HTTP (atomowa aktualizacja w SQLite). */
  function reconcileQuotaLease(leaseId, {
    ok = true,
    status = 200,
    modelId = null,
    tokensIn = 0,
    tokensOut = 0,
    neuronsUsedDelta = 0,
    costPlnDelta = 0,
    rateLimitHeaders = null,
    cooldownUntilMs = 0,
    isDailyLimit = false,
    cooldownReason = null,
    nowMs = Date.now(),
  } = {}) {
    const lease = inFlightLeases.get(leaseId);
    if (lease) inFlightLeases.delete(leaseId);
    const pid = lease?.providerId;
    if (!pid) return null;
    return recordOutcome({
      providerId: pid,
      ok,
      status,
      modelId: modelId || lease.modelId,
      tokensIn,
      tokensOut,
      neuronsUsedDelta,
      costPlnDelta,
      rateLimitHeaders,
      cooldownUntilMs,
      isDailyLimit,
      cooldownReason,
      nowMs,
    });
  }

  /** Bezpośredni zapis wyniku i nagłówków limitów do trwałego magazynu SQLite. */
  function recordOutcome({
    providerId,
    ok = true,
    status = 200,
    modelId = null,
    tokensIn = 0,
    tokensOut = 0,
    neuronsUsedDelta = 0,
    costPlnDelta = 0,
    rateLimitHeaders = null,
    cooldownUntilMs = 0,
    isDailyLimit = false,
    cooldownReason = null,
    nowMs = Date.now(),
  } = {}) {
    const row = getRow(providerId, nowMs);
    row.sessionCalls += 1;
    row.dailyCallsCount += 1;
    row.monthlyCallsUsed += 1;
    if (ok) row.sessionSuccesses += 1;
    if (Number(status) === 429) row.sessionRateLimits += 1;
    row.sessionTokensIn += Math.max(0, Number(tokensIn) || 0);
    row.sessionTokensOut += Math.max(0, Number(tokensOut) || 0);
    row.sessionCostPln += Math.max(0, Number(costPlnDelta) || 0);
    if (modelId) row.lastModel = modelId;
    row.lastCallAtMs = nowMs;

    if (row.providerId === "cloudflare" && (neuronsUsedDelta > 0 || tokensIn + tokensOut > 0)) {
      const delta = neuronsUsedDelta > 0
        ? neuronsUsedDelta
        : Math.max(10, Math.ceil((tokensIn + tokensOut) / 20));
      row.neuronsUsed += delta;
    }

    if (rateLimitHeaders && typeof rateLimitHeaders === "object") {
      row.lastHeadersJson = JSON.stringify(rateLimitHeaders);
      const limitReq = toNumOrNull(rateLimitHeaders.limitRequests);
      const remReq = toNumOrNull(rateLimitHeaders.remainingRequests);
      const resetReqMs = parseIsoOrSecondsToMs(rateLimitHeaders.resetRequests || rateLimitHeaders.reset, nowMs);
      if (limitReq !== null) {
        row.rpmLimit = limitReq;
        row.rpmReliability = RELIABILITY_LABELS.CONFIRMED;
        row.rpmUpdatedAtMs = nowMs;
      }
      if (remReq !== null) {
        row.rpmRemaining = remReq;
        row.rpmReliability = RELIABILITY_LABELS.CONFIRMED;
        row.rpmUpdatedAtMs = nowMs;
      }
      if (resetReqMs !== null) row.rpmResetAtMs = resetReqMs;

      const limitTok = toNumOrNull(rateLimitHeaders.limitTokens);
      const remTok = toNumOrNull(rateLimitHeaders.remainingTokens);
      const resetTokMs = parseIsoOrSecondsToMs(rateLimitHeaders.resetTokens, nowMs);
      if (limitTok !== null) {
        row.tpmLimit = limitTok;
        row.tpmReliability = RELIABILITY_LABELS.CONFIRMED;
        row.tpmUpdatedAtMs = nowMs;
      }
      if (remTok !== null) {
        row.tpmRemaining = remTok;
        row.tpmReliability = RELIABILITY_LABELS.CONFIRMED;
        row.tpmUpdatedAtMs = nowMs;
      }
      if (resetTokMs !== null) row.tpmResetAtMs = resetTokMs;
      const inTokRem = toNumOrNull(rateLimitHeaders.remainingInputTokens);
      const outTokRem = toNumOrNull(rateLimitHeaders.remainingOutputTokens);
      if (inTokRem !== null) row.inputTpmRemaining = inTokRem;
      if (outTokRem !== null) row.outputTpmRemaining = outTokRem;

      const rpdLim = toNumOrNull(rateLimitHeaders.limitDailyRequests);
      const rpdRem = toNumOrNull(rateLimitHeaders.remainingDailyRequests);
      if (rpdLim !== null) {
        row.rpdLimit = rpdLim;
        row.rpdReliability = RELIABILITY_LABELS.CONFIRMED;
      }
      if (rpdRem !== null) {
        row.rpdRemaining = rpdRem;
        row.rpdReliability = RELIABILITY_LABELS.CONFIRMED;
      }
    }

    if (cooldownUntilMs > nowMs) {
      row.cooldownUntilMs = Math.max(row.cooldownUntilMs || 0, Math.round(cooldownUntilMs));
      row.isDailyCooldown = Boolean(isDailyLimit);
      row.cooldownReason = cooldownReason || (isDailyLimit ? "limit dzienny (RPD)" : "cooldown / limit chwilowy");
    }

    persistProvider(row);
    return row;
  }

  /** Bezpośrednio zapisz stan potwierdzonego lub szacowanego limitu (np. seed/test). */
  function seedProviderQuota(providerId, patch = {}, nowMs = Date.now()) {
    const row = getRow(providerId, nowMs);
    Object.assign(row, patch);
    if (patch.rpmRemaining !== undefined && patch.rpmUpdatedAtMs === undefined) row.rpmUpdatedAtMs = nowMs;
    if (patch.tpmRemaining !== undefined && patch.tpmUpdatedAtMs === undefined) row.tpmUpdatedAtMs = nowMs;
    persistProvider(row);
    return row;
  }

  function setProviderToggle(providerId, { enabled, pinned } = {}) {
    const row = getRow(providerId);
    if (typeof enabled === "boolean") row.enabled = enabled;
    if (typeof pinned === "boolean") row.pinned = pinned;
    persistProvider(row);
    return { providerId: row.providerId, enabled: row.enabled, pinned: row.pinned };
  }

  function markModelDead(providerId, modelId, ttlMs = DEAD_MODEL_TTL_MS, nowMs = Date.now()) {
    const row = getRow(providerId, nowMs);
    let dead = {};
    try { dead = JSON.parse(row.deadModelsJson || "{}"); } catch { dead = {}; }
    dead[String(modelId)] = nowMs + ttlMs;
    row.deadModelsJson = JSON.stringify(dead);
    persistProvider(row);
  }

  function isModelDead(providerId, modelId, nowMs = Date.now()) {
    const row = getRow(providerId, nowMs);
    let dead = {};
    try { dead = JSON.parse(row.deadModelsJson || "{}"); } catch { return false; }
    const until = Number(dead[String(modelId)] || 0);
    if (!until) return false;
    if (nowMs >= until) {
      delete dead[String(modelId)];
      row.deadModelsJson = JSON.stringify(dead);
      persistProvider(row);
      return false;
    }
    return true;
  }

  function clearDeadModels(providerId) {
    const row = getRow(providerId);
    row.deadModelsJson = "{}";
    row.cooldownUntilMs = 0;
    row.isDailyCooldown = false;
    row.cooldownReason = null;
    persistProvider(row);
  }

  /**
   * Zbuduj uczciwy, rozdzielony snapshot metryk dla pojedynczego dostawcy.
   * ZERO zmyślonych procentów: gdy limit lub saldo są nieznane -> `remainingPct: null`, `reliability: "NIEZNANA"`.
   */
  function getProviderSnapshot(providerId, { keyPoolSize = 1, nowMs = Date.now() } = {}) {
    const pid = String(providerId || "").toLowerCase();
    const row = getRow(pid, nowMs);
    const meta = getProviderEconomyMeta(pid);
    const inflight = getInFlightTotals(pid, nowMs);

    if (pid === "ollama") {
      return {
        providerId: pid,
        enabled: row.enabled,
        pinned: row.pinned,
        reliability: RELIABILITY_LABELS.CONFIRMED,
        remainingPct: 100,
        momentary: {
          rpmRemaining: null,
          rpmLimit: null,
          tpmRemaining: null,
          tpmLimit: null,
          inFlight: inflight.count,
          reliability: RELIABILITY_LABELS.CONFIRMED,
          labelPl: "Lokalny ∞",
        },
        daily: {
          rpdRemaining: null,
          rpdLimit: null,
          neuronsUsed: null,
          neuronsLimit: null,
          monthlyCallsUsed: null,
          monthlyCallsLimit: null,
          resetAtIso: null,
          warsawReset: { remainingSec: null, countdownPl: "∞", warsawClockPl: "—", fullLabelPl: "Lokalny bez limitu" },
          reliability: RELIABILITY_LABELS.CONFIRMED,
        },
        session: {
          calls: row.sessionCalls,
          successes: row.sessionSuccesses,
          rateLimits: row.sessionRateLimits,
          tokensIn: row.sessionTokensIn,
          tokensOut: row.sessionTokensOut,
          costPln: 0,
          dailyCallsCount: row.dailyCallsCount,
          lastModel: row.lastModel,
          lastCallAtIso: row.lastCallAtMs > 0 ? new Date(row.lastCallAtMs).toISOString() : null,
        },
        cooldownUntilMs: 0,
        cooldownRemainingSec: 0,
        isDailyCooldown: false,
        rawHeaders: null,
        resetWindowLabelPl: getDstAwareResetWindowLabelPl(pid, keyPoolSize, nowMs),
      };
    }

    // Chwilowa wiarygodność RPM/TPM
    const rpmAgeMs = row.rpmUpdatedAtMs > 0 ? nowMs - row.rpmUpdatedAtMs : Infinity;
    const rpmIsStale = row.rpmRemaining !== null && rpmAgeMs > MOMENTARY_TTL_MS && (!row.rpmResetAtMs || nowMs >= row.rpmResetAtMs);
    const rpmReliability = row.rpmRemaining !== null
      ? (rpmIsStale ? RELIABILITY_LABELS.STALE : row.rpmReliability)
      : RELIABILITY_LABELS.UNKNOWN;

    const tpmAgeMs = row.tpmUpdatedAtMs > 0 ? nowMs - row.tpmUpdatedAtMs : Infinity;
    const tpmIsStale = row.tpmRemaining !== null && tpmAgeMs > MOMENTARY_TTL_MS && (!row.tpmResetAtMs || nowMs >= row.tpmResetAtMs);
    const tpmReliability = row.tpmRemaining !== null
      ? (tpmIsStale ? RELIABILITY_LABELS.STALE : row.tpmReliability)
      : RELIABILITY_LABELS.UNKNOWN;

    // Dobowy reset i wiarygodność
    let dailyResetAtMs = null;
    if (meta?.resetStrategy === "pt_midnight") dailyResetAtMs = computeNextZoneMidnightMs(nowMs, "America/Los_Angeles");
    else if (meta?.resetStrategy === "utc_midnight") dailyResetAtMs = computeNextZoneMidnightMs(nowMs, "UTC");
    else if (meta?.resetStrategy === "monthly_utc") dailyResetAtMs = computeNextMonthUtcMs(nowMs);

    const effectiveRpdLimit = row.rpdLimit ?? null;
    const effectiveRpdRemaining = row.rpdRemaining ?? null;
    let dailyReliability = RELIABILITY_LABELS.UNKNOWN;
    let dailyRemainingPct = null;

    if (pid === "cloudflare" && row.neuronsLimit > 0) {
      dailyReliability = RELIABILITY_LABELS.ESTIMATED;
      dailyRemainingPct = Math.max(0, Math.min(100, Math.round(((row.neuronsLimit - row.neuronsUsed) / row.neuronsLimit) * 100)));
    } else if (pid === "cohere" && row.monthlyCallsLimit > 0) {
      dailyReliability = RELIABILITY_LABELS.ESTIMATED;
      dailyRemainingPct = Math.max(0, Math.min(100, Math.round(((row.monthlyCallsLimit - row.monthlyCallsUsed) / row.monthlyCallsLimit) * 100)));
    } else if (effectiveRpdLimit > 0 && effectiveRpdRemaining !== null) {
      dailyReliability = row.rpdReliability || RELIABILITY_LABELS.CONFIRMED;
      dailyRemainingPct = Math.max(0, Math.min(100, Math.round((effectiveRpdRemaining / effectiveRpdLimit) * 100)));
    }

    const rpmRemainingPct = row.rpmLimit > 0 && row.rpmRemaining !== null && !rpmIsStale
      ? Math.max(0, Math.min(100, Math.round((row.rpmRemaining / row.rpmLimit) * 100)))
      : null;

    // Główny uczciwy % paliwa: preferuj potwierdzony dobowy lub chwilowy, w przeciwnym razie `null` (NIE ZMYŚLAMY!).
    const primaryReliability = dailyRemainingPct !== null
      ? dailyReliability
      : (rpmRemainingPct !== null ? rpmReliability : (rpmIsStale || tpmIsStale ? RELIABILITY_LABELS.STALE : RELIABILITY_LABELS.UNKNOWN));
    const remainingPct = dailyRemainingPct !== null ? dailyRemainingPct : rpmRemainingPct;

    const cooldownRemainingSec = row.cooldownUntilMs > nowMs ? Math.max(1, Math.ceil((row.cooldownUntilMs - nowMs) / 1000)) : 0;
    const effectiveResetMs = cooldownRemainingSec > 0 ? row.cooldownUntilMs : dailyResetAtMs;
    const warsawReset = formatResetCountdownWarsaw(effectiveResetMs, nowMs);

    let rawHeaders = null;
    if (row.lastHeadersJson) {
      try { rawHeaders = JSON.parse(row.lastHeadersJson); } catch { rawHeaders = null; }
    }

    return {
      providerId: pid,
      enabled: row.enabled,
      pinned: row.pinned,
      reliability: primaryReliability,
      remainingPct,
      momentary: {
        rpmRemaining: row.rpmRemaining,
        rpmLimit: row.rpmLimit,
        rpmPct: rpmRemainingPct,
        rpmResetAtIso: row.rpmResetAtMs ? new Date(row.rpmResetAtMs).toISOString() : null,
        tpmRemaining: row.tpmRemaining,
        tpmLimit: row.tpmLimit,
        inputTpmRemaining: row.inputTpmRemaining,
        outputTpmRemaining: row.outputTpmRemaining,
        inFlight: inflight.count,
        reliability: rpmReliability !== RELIABILITY_LABELS.UNKNOWN ? rpmReliability : tpmReliability,
        labelPl: row.rpmLimit !== null && row.rpmRemaining !== null
          ? `${Math.max(0, row.rpmRemaining - inflight.reqs)}/${row.rpmLimit} RPM`
          : (row.tpmLimit !== null && row.tpmRemaining !== null ? `${row.tpmRemaining}/${row.tpmLimit} TPM` : "Brak nagłówków"),
      },
      daily: {
        rpdRemaining: effectiveRpdRemaining,
        rpdLimit: effectiveRpdLimit,
        neuronsUsed: pid === "cloudflare" ? row.neuronsUsed : null,
        neuronsLimit: pid === "cloudflare" ? row.neuronsLimit : null,
        monthlyCallsUsed: pid === "cohere" ? row.monthlyCallsUsed : null,
        monthlyCallsLimit: pid === "cohere" ? row.monthlyCallsLimit : null,
        resetAtIso: effectiveResetMs ? new Date(effectiveResetMs).toISOString() : null,
        warsawReset,
        reliability: dailyReliability,
        pct: dailyRemainingPct,
      },
      session: {
        calls: row.sessionCalls,
        successes: row.sessionSuccesses,
        rateLimits: row.sessionRateLimits,
        tokensIn: row.sessionTokensIn,
        tokensOut: row.sessionTokensOut,
        costPln: Number(row.sessionCostPln.toFixed(4)),
        dailyCallsCount: row.dailyCallsCount,
        lastModel: row.lastModel,
        lastCallAtIso: row.lastCallAtMs > 0 ? new Date(row.lastCallAtMs).toISOString() : null,
      },
      cooldownUntilMs: cooldownRemainingSec > 0 ? row.cooldownUntilMs : 0,
      cooldownRemainingSec,
      isDailyCooldown: cooldownRemainingSec > 0 ? Boolean(row.isDailyCooldown) : false,
      rawHeaders,
      resetWindowLabelPl: getDstAwareResetWindowLabelPl(pid, keyPoolSize, nowMs),
    };
  }

  /** Estymacja Pre-Flight przed wysłaniem misji (bez ukrytych kosztów). */
  function estimateMissionPreFlight({
    goal = "",
    targetFilesCount = 1,
    difficultyScore = 45,
    infinityMode = "FREE_LOCK",
    providersTelemetry = [],
  } = {}) {
    const score = Math.max(10, Math.min(100, Number(difficultyScore) || 45));
    const files = Math.max(1, Math.min(20, Number(targetFilesCount) || 1));
    const textFactor = Math.min(3, Math.ceil(String(goal || "").length / 300));
    const estimatedCalls = Math.max(3, Math.min(28, Math.round(2 + score / 14 + files * 1.4 + textFactor)));
    const estimatedInputTokens = estimatedCalls * (1400 + files * 450);
    const estimatedOutputTokens = estimatedCalls * (450 + Math.round(score * 6));
    const estimatedCostPln = (infinityMode === "FREE_LOCK" || infinityMode === "LOCAL_ONLY" || infinityMode === "SUBSCRIPTION")
      ? 0
      : Number(((estimatedInputTokens / 1_000_000) * 12 + (estimatedOutputTokens / 1_000_000) * 60).toFixed(2));
    const readyProviders = (Array.isArray(providersTelemetry) ? providersTelemetry : [])
      .filter((p) => p && p.enabled !== false && p.status === "ready");
    const enoughFuelProviders = readyProviders
      .filter((p) => {
        if (p.id === "ollama") return true;
        if (p.daily?.rpdRemaining !== null && p.daily?.rpdRemaining < estimatedCalls) return false;
        if (p.daily?.neuronsLimit !== null && p.daily?.neuronsLimit - (p.daily?.neuronsUsed || 0) < estimatedCalls * 80) return false;
        return true;
      })
      .map((p) => p.id);
    return {
      ok: true,
      infinityMode,
      estimatedCalls,
      estimatedInputTokens,
      estimatedOutputTokens,
      estimatedCostPln,
      readyCount: readyProviders.length,
      enoughFuelProviders,
      verdictPl: enoughFuelProviders.length > 0
        ? `Gotowe (${enoughFuelProviders.length} dostawców pokrywa ~${estimatedCalls} wywołań, koszt ~${estimatedCostPln.toFixed(2).replace(".", ",")} PLN).`
        : "Brak potwierdzonego zapasu — router użyje dostępnych darmowych lub lokalnych modeli z automatycznym failoverem.",
    };
  }

  function getTotalSessionCostPln() {
    let total = 0;
    for (const row of cache.values()) total += Number(row.sessionCostPln || 0);
    return Number(total.toFixed(4));
  }

  function close() {
    if (db) {
      try { db.close(); } catch { /* ignore */ }
      db = null;
    }
  }

  return {
    storageKind,
    dbPath: resolvedDbPath,
    acquireQuotaLease,
    reconcileQuotaLease,
    recordOutcome,
    seedProviderQuota,
    setProviderToggle,
    isProviderEnabled: (pid) => getRow(pid).enabled !== false,
    isProviderPinned: (pid) => Boolean(getRow(pid).pinned),
    markModelDead,
    isModelDead,
    clearDeadModels,
    getProviderSnapshot,
    getInFlightTotals,
    estimateMissionPreFlight,
    getTotalSessionCostPln,
    close,
  };
}
