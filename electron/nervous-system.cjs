"use strict";

/**
 * JARVIS 7.0 — Always-On Nervous System & RAM Guard
 *
 * Lekki nadzorca połączeń w tle (bez przeglądarki Chromium, zero zależności zewnętrznych):
 * - utrzymuje gotowość lokalnych usług: Live Voice (:3230), Ollama (:11434), Site-OS (:3210), BrowserBridge,
 * - pilnuje budżetu RAM (np. 3,8 GB RAM na maszynie właściciela): czyta `/proc/meminfo` (fallback `os`),
 *   klasyfikuje poziom presji `ok` / `tight` / `critical`,
 * - przy presji pamięci (lub na żądanie) sprząta stare pliki tymczasowe z `/dev/shm/jarvis-runtime`
 *   oraz w trybie `critical` zwalnia pamięć podręczną sesji Chromium (nigdy nie zamyka pracy użytkownika),
 * - emituje zdarzenie `jarvis:nervous-status` do renderera tylko wtedy, gdy zmieni się stan usług lub poziom RAM.
 */
const fs = require("node:fs");
const os = require("node:os");

const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
const DEFAULT_LIVE_URL = "http://127.0.0.1:3230";
const DEFAULT_POLL_INTERVAL_MS = 20_000;
const DEFAULT_TIGHT_RAM_MB = 650;
const DEFAULT_CRITICAL_RAM_MB = 350;
const LIVE_RESTART_WINDOW_MS = 5 * 60_000;
const LIVE_MAX_RESTARTS_IN_WINDOW = 3;
const TRIM_DEBOUNCE_MS = 60_000;

/**
 * Pure: parsuje zawartość `/proc/meminfo` na wartości w MB (z fallbackiem na `os`).
 */
function parseLinuxMemInfoText(rawText) {
  const txt = String(rawText || "");
  if (!txt) return null;
  const pickKb = (key) => {
    const m = txt.match(new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, "m"));
    return m ? Number(m[1]) : null;
  };
  const totalKb = pickKb("MemTotal");
  const availKb = pickKb("MemAvailable");
  const freeKb = pickKb("MemFree");
  if (!Number.isFinite(totalKb) || totalKb <= 0) return null;
  const effectiveAvailKb = Number.isFinite(availKb) && availKb >= 0
    ? availKb
    : (Number.isFinite(freeKb) && freeKb >= 0 ? freeKb : 0);
  const totalMb = Math.round(totalKb / 1024);
  const availableMb = Math.round(effectiveAvailKb / 1024);
  const freeMb = Math.round((Number.isFinite(freeKb) ? freeKb : effectiveAvailKb) / 1024);
  const usedPct = Math.max(0, Math.min(100, Math.round(((totalMb - availableMb) / Math.max(1, totalMb)) * 100)));
  return { totalMb, availableMb, freeMb, usedPct, source: "proc_meminfo" };
}

/**
 * Czyta aktualny stan RAM (`/proc/meminfo` na Linuksie, fallback `os.totalmem()/os.freemem()`).
 */
function readLinuxMemInfo(fsImpl = fs, osImpl = os) {
  try {
    if (fsImpl && typeof fsImpl.readFileSync === "function") {
      const raw = fsImpl.readFileSync("/proc/meminfo", "utf8");
      const parsed = parseLinuxMemInfoText(raw);
      if (parsed) return parsed;
    }
  } catch {
    /* fallback poniżej */
  }
  const totalMb = Math.max(1, Math.round((Number(osImpl.totalmem()) || 0) / (1024 * 1024)));
  const freeMb = Math.max(0, Math.round((Number(osImpl.freemem()) || 0) / (1024 * 1024)));
  const availableMb = freeMb;
  const usedPct = Math.max(0, Math.min(100, Math.round(((totalMb - availableMb) / totalMb) * 100)));
  return { totalMb, availableMb, freeMb, usedPct, source: "os" };
}

/**
 * Pure: klasyfikuje poziom presji RAM.
 */
function classifyRamLevel(availableMb, tightRamMb = DEFAULT_TIGHT_RAM_MB, criticalRamMb = DEFAULT_CRITICAL_RAM_MB) {
  const avail = Number(availableMb) || 0;
  if (avail <= criticalRamMb) return "critical";
  if (avail <= tightRamMb) return "tight";
  return "ok";
}

function createNervousSystem(opts = {}) {
  const localLive = opts.localLive || null;
  const localSiteOs = opts.localSiteOs || null;
  const localOllama = opts.localOllama || null;
  const getBrowserBridge = opts.getBrowserBridge || null;
  const getMainWindow = opts.getMainWindow || null;
  const ensureRamRuntimeDir = opts.ensureRamRuntimeDir || null;
  const onStatusChange = typeof opts.onStatusChange === "function" ? opts.onStatusChange : null;
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const fsImpl = opts.fsImpl || fs;
  const osImpl = opts.osImpl || os;
  const nowFn = typeof opts.nowFn === "function" ? opts.nowFn : Date.now;
  const ollamaUrl = String(opts.ollamaUrl || DEFAULT_OLLAMA_URL).replace(/\/+$/, "");
  const liveUrl = String(opts.liveUrl || DEFAULT_LIVE_URL).replace(/\/+$/, "");
  const pollIntervalMs = Number.isFinite(opts.pollIntervalMs) && opts.pollIntervalMs >= 1000
    ? Math.floor(opts.pollIntervalMs)
    : DEFAULT_POLL_INTERVAL_MS;
  const bootDelayMs = Number.isFinite(opts.bootDelayMs) && opts.bootDelayMs >= 0
    ? Math.floor(opts.bootDelayMs)
    : 1500;
  const tightRamMb = Number.isFinite(opts.tightRamMb) ? Number(opts.tightRamMb) : DEFAULT_TIGHT_RAM_MB;
  const criticalRamMb = Number.isFinite(opts.criticalRamMb) ? Number(opts.criticalRamMb) : DEFAULT_CRITICAL_RAM_MB;

  let bootTimer = null;
  let pollTimer = null;
  let running = false;
  let healingPromise = null;
  let liveStoppedByUser = false;
  let liveRestartTimestamps = [];
  let lastTrimAt = 0;
  let lastFingerprint = "";

  let lastStatus = {
    ok: true,
    running: false,
    updatedAt: 0,
    lastReason: "init",
    liveStoppedByUser: false,
    services: {
      liveVoice: { ok: false, running: false, url: liveUrl, restartsInWindow: 0 },
      ollama: { ok: false, running: false, url: ollamaUrl, modelCount: 0 },
      siteOs: { ok: false, running: false },
      browserBridge: { ok: false, running: false },
    },
    ram: {
      totalMb: 0,
      availableMb: 0,
      freeMb: 0,
      usedPct: 0,
      level: "ok",
      source: "init",
      lastTrimAt: 0,
      lastTrimReason: null,
      trimmedEntries: 0,
    },
  };

  function computeFingerprint(st) {
    return JSON.stringify({
      lv: Boolean(st.services.liveVoice.running),
      ol: Boolean(st.services.ollama.running),
      om: Number(st.services.ollama.modelCount || 0),
      so: Boolean(st.services.siteOs.running),
      bb: Boolean(st.services.browserBridge.running),
      rl: st.ram.level,
      stop: Boolean(st.liveStoppedByUser),
    });
  }

  function emitIfChanged(status, forceEmit = false) {
    const fp = computeFingerprint(status);
    const changed = fp !== lastFingerprint;
    lastFingerprint = fp;
    if (!changed && !forceEmit) return;
    try {
      const win = typeof getMainWindow === "function" ? getMainWindow() : null;
      if (win && !win.isDestroyed?.() && win.webContents && typeof win.webContents.send === "function") {
        win.webContents.send("jarvis:nervous-status", status);
      }
    } catch {
      /* ignore IPC send errors during teardown */
    }
    if (onStatusChange) {
      try { onStatusChange(status); } catch { /* ignore */ }
    }
  }

  async function probeOllama() {
    if (typeof fetchImpl !== "function") {
      if (localOllama && typeof localOllama.status === "function") {
        try {
          const st = await localOllama.status();
          return {
            ok: Boolean(st && (st.running || st.healthy)),
            running: Boolean(st && (st.running || st.healthy)),
            url: ollamaUrl,
            modelCount: Number(st && st.modelCount) || 0,
          };
        } catch {
          return { ok: false, running: false, url: ollamaUrl, modelCount: 0 };
        }
      }
      return { ok: false, running: false, url: ollamaUrl, modelCount: 0 };
    }
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 1500) : null;
    if (timer && typeof timer.unref === "function") timer.unref();
    try {
      const res = await fetchImpl(`${ollamaUrl}/api/tags`, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res || !res.ok) return { ok: false, running: false, url: ollamaUrl, modelCount: 0 };
      const data = await res.json().catch(() => null);
      const count = Array.isArray(data && data.models) ? data.models.length : 0;
      return { ok: true, running: true, url: ollamaUrl, modelCount: count };
    } catch {
      return { ok: false, running: false, url: ollamaUrl, modelCount: 0 };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function checkAndHealLive(now) {
    liveRestartTimestamps = liveRestartTimestamps.filter((ts) => now - ts < LIVE_RESTART_WINDOW_MS);
    if (!localLive || typeof localLive !== "function") {
      return { ok: false, running: false, url: liveUrl, restartsInWindow: liveRestartTimestamps.length };
    }
    let mgr = null;
    try {
      mgr = localLive();
    } catch {
      return { ok: false, running: false, url: liveUrl, restartsInWindow: liveRestartTimestamps.length };
    }
    if (!mgr) {
      return { ok: false, running: false, url: liveUrl, restartsInWindow: liveRestartTimestamps.length };
    }
    let cur = null;
    if (typeof mgr.status === "function") {
      try {
        cur = await mgr.status();
      } catch {
        cur = null;
      }
    }
    if (cur && (cur.healthy || cur.running)) {
      return {
        ok: true,
        running: true,
        healthy: Boolean(cur.healthy !== false),
        url: liveUrl,
        restartsInWindow: liveRestartTimestamps.length,
      };
    }
    if (liveStoppedByUser) {
      return {
        ok: false,
        running: false,
        stoppedByUser: true,
        url: liveUrl,
        restartsInWindow: liveRestartTimestamps.length,
      };
    }
    if (liveRestartTimestamps.length >= LIVE_MAX_RESTARTS_IN_WINDOW) {
      return {
        ok: false,
        running: false,
        backoff: true,
        url: liveUrl,
        restartsInWindow: liveRestartTimestamps.length,
      };
    }
    if (typeof mgr.ensure === "function") {
      liveRestartTimestamps.push(now);
      try {
        const res = await mgr.ensure(liveUrl);
        return {
          ok: Boolean(res && res.ok),
          running: Boolean(res && res.ok),
          started: Boolean(res && res.started),
          url: (res && res.url) || liveUrl,
          error: res && res.ok ? undefined : (res && res.error) || undefined,
          restartsInWindow: liveRestartTimestamps.length,
        };
      } catch (err) {
        return {
          ok: false,
          running: false,
          url: liveUrl,
          error: String(err && err.message ? err.message : err),
          restartsInWindow: liveRestartTimestamps.length,
        };
      }
    }
    return { ok: false, running: false, url: liveUrl, restartsInWindow: liveRestartTimestamps.length };
  }

  async function probeSiteOs() {
    if (!localSiteOs || typeof localSiteOs !== "function") return { ok: false, running: false };
    try {
      const mgr = localSiteOs();
      if (!mgr || typeof mgr.status !== "function") return { ok: false, running: false };
      const st = await mgr.status();
      return {
        ok: Boolean(st && (st.running || st.healthy)),
        running: Boolean(st && (st.running || st.healthy)),
        url: st && st.url ? String(st.url) : "http://127.0.0.1:3210",
      };
    } catch {
      return { ok: false, running: false };
    }
  }

  async function probeBrowserBridge() {
    if (!getBrowserBridge || typeof getBrowserBridge !== "function") return { ok: false, running: false };
    try {
      const bb = getBrowserBridge();
      if (!bb) return { ok: false, running: false };
      if (typeof bb.getStatus === "function") {
        const st = await bb.getStatus();
        return { ok: Boolean(st && st.ok !== false), running: Boolean(st && (st.running || st.connected || st.listening)) };
      }
      if (typeof bb.command === "function") {
        const st = await bb.command({ action: "status" });
        const connected = Boolean(st && (st.connected || (st.result && st.result.connected)));
        const listening = Boolean(st && (st.ok !== false && st.status !== "UNAVAILABLE"));
        return { ok: listening, running: connected || listening, connected };
      }
      return { ok: false, running: false };
    } catch {
      return { ok: false, running: false };
    }
  }

  async function trimMemoryIfNeeded(ramInfo, level, forceTrim, now) {
    let trimmedEntries = 0;
    let clearedCache = false;
    const shouldTrim = forceTrim || (level !== "ok" && (now - lastTrimAt >= TRIM_DEBOUNCE_MS));
    if (!shouldTrim) {
      return { trimmedEntries: 0, clearedCache: false, lastTrimAt, lastTrimReason: lastStatus.ram.lastTrimReason };
    }
    lastTrimAt = now;
    if (ensureRamRuntimeDir && typeof ensureRamRuntimeDir === "function") {
      try {
        const ramDir = ensureRamRuntimeDir();
        if (ramDir && typeof ramDir.cleanupOlderThan === "function") {
          const out = ramDir.cleanupOlderThan(5 * 60_000);
          if (typeof out === "number") trimmedEntries = out;
          else if (out && typeof out.removed === "number") trimmedEntries = out.removed;
        }
      } catch {
        /* best effort */
      }
    }
    if (level === "critical" || forceTrim) {
      try {
        const win = typeof getMainWindow === "function" ? getMainWindow() : null;
        if (win && !win.isDestroyed?.() && win.webContents && win.webContents.session && typeof win.webContents.session.clearCache === "function") {
          await win.webContents.session.clearCache().catch(() => {});
          clearedCache = true;
        }
      } catch {
        /* best effort */
      }
    }
    return {
      trimmedEntries,
      clearedCache,
      lastTrimAt: now,
      lastTrimReason: forceTrim ? "manual" : level,
      availableMbAtTrim: ramInfo.availableMb,
    };
  }

  async function healNow(healOpts = {}) {
    if (healingPromise) return healingPromise;
    const reason = String(healOpts.reason || "poll");
    const forceTrim = Boolean(healOpts.trimRam);
    healingPromise = (async () => {
      const now = nowFn();
      const mem = readLinuxMemInfo(fsImpl, osImpl);
      const level = classifyRamLevel(mem.availableMb, tightRamMb, criticalRamMb);
      const [liveVoice, ollama, siteOs, browserBridge, trimInfo] = await Promise.all([
        checkAndHealLive(now),
        probeOllama(),
        probeSiteOs(),
        probeBrowserBridge(),
        trimMemoryIfNeeded(mem, level, forceTrim, now),
      ]);
      const nextStatus = {
        ok: true,
        running,
        updatedAt: now,
        lastReason: reason,
        liveStoppedByUser,
        services: { liveVoice, ollama, siteOs, browserBridge },
        ram: {
          ...mem,
          level,
          lastTrimAt: trimInfo.lastTrimAt,
          lastTrimReason: trimInfo.lastTrimReason,
          trimmedEntries: trimInfo.trimmedEntries,
          clearedCache: trimInfo.clearedCache,
        },
      };
      lastStatus = nextStatus;
      emitIfChanged(nextStatus, reason === "manual" || forceTrim);
      return nextStatus;
    })().finally(() => {
      healingPromise = null;
    });
    return healingPromise;
  }

  function start() {
    if (running) return;
    running = true;
    lastStatus = { ...lastStatus, running: true };
    if (bootDelayMs === 0) {
      void healNow({ reason: "boot" });
    } else {
      bootTimer = setTimeout(() => {
        bootTimer = null;
        if (running) void healNow({ reason: "boot" });
      }, bootDelayMs);
      if (bootTimer && typeof bootTimer.unref === "function") bootTimer.unref();
    }
    pollTimer = setInterval(() => {
      if (running) void healNow({ reason: "poll" });
    }, pollIntervalMs);
    if (pollTimer && typeof pollTimer.unref === "function") pollTimer.unref();
  }

  function stop() {
    running = false;
    if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    lastStatus = { ...lastStatus, running: false };
  }

  function markLiveStoppedByUser(flag) {
    liveStoppedByUser = Boolean(flag);
    if (!liveStoppedByUser) {
      liveRestartTimestamps = [];
    }
    lastStatus = { ...lastStatus, liveStoppedByUser };
  }

  function getStatus() {
    const mem = readLinuxMemInfo(fsImpl, osImpl);
    const level = classifyRamLevel(mem.availableMb, tightRamMb, criticalRamMb);
    return {
      ...lastStatus,
      running,
      liveStoppedByUser,
      ram: {
        ...lastStatus.ram,
        ...mem,
        level,
      },
    };
  }

  return {
    start,
    stop,
    getStatus,
    healNow,
    markLiveStoppedByUser,
  };
}

module.exports = {
  DEFAULT_OLLAMA_URL,
  DEFAULT_LIVE_URL,
  DEFAULT_TIGHT_RAM_MB,
  DEFAULT_CRITICAL_RAM_MB,
  parseLinuxMemInfoText,
  readLinuxMemInfo,
  classifyRamLevel,
  createNervousSystem,
};
