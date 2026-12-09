"use strict";

// === JARVIS Reactive Local Event Engine ($0 local observer) ===
// Watches Downloads directory for newly landed files, monitors disk space, Ollama & :3230 health.
// Smart Downloads NEVER deletes files and ONLY suggests or executes explicit reversible moves within downloadsDir.

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const nodeCrypto = require("node:crypto");

const CATEGORY_META = {
  installer: { folder: "Instalatory", exts: new Set([".deb", ".appimage", ".exe", ".msi", ".rpm", ".snap"]) },
  archive: { folder: "Archiwa", exts: new Set([".zip", ".tar", ".gz", ".tgz", ".7z", ".rar", ".xz", ".bz2"]) },
  document: { folder: "Dokumenty", exts: new Set([".pdf", ".docx", ".doc", ".xlsx", ".xls", ".csv", ".md", ".txt", ".odt", ".pptx"]) },
  image: { folder: "Obrazy", exts: new Set([".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif", ".bmp"]) },
  media: { folder: "Media", exts: new Set([".mp4", ".mp3", ".wav", ".mkv", ".webm", ".flac", ".ogg", ".mov"]) },
  code: { folder: "Kod", exts: new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".json", ".sh", ".ipynb", ".yaml", ".yml"]) },
};

const INCOMPLETE_DOWNLOAD_RE = /\.(?:part|crdownload|tmp|download)$/i;

function classifyDownloadFile(filename) {
  const lower = String(filename || "").toLowerCase().trim();
  if (!lower) return "other";
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tar.xz") || lower.endsWith(".tar.bz2")) {
    return "archive";
  }
  const ext = path.extname(lower);
  for (const [cat, info] of Object.entries(CATEGORY_META)) {
    if (info.exts.has(ext)) return cat;
  }
  return "other";
}

function categoryFolderName(category) {
  return CATEGORY_META[category]?.folder || "Inne";
}

function isSafeSingleFileName(fileName) {
  const s = String(fileName || "");
  if (!s || s === "." || s === "..") return false;
  if (s.includes("/") || s.includes("\\") || s.includes("\0")) return false;
  if (s.startsWith(".")) return false;
  return true;
}

function createDesktopEventEngine(opts = {}) {
  const downloadsDir = opts.downloadsDir ? path.resolve(opts.downloadsDir) : path.join(opts.homeDir || os.homedir() || "/tmp", "Downloads");
  const pollIntervalMs = Math.max(5000, Number(opts.pollIntervalMs || 30_000));
  const diskLowThresholdPct = Math.max(2, Math.min(50, Number(opts.diskLowThresholdPct || 10)));
  const cooldownMs = Math.max(1000, Number(opts.cooldownMs || 10 * 60_000));
  const nowFn = opts.now || Date.now;

  const checkDisk = opts.checkDisk || null;
  const checkOllama = opts.checkOllama || null;
  const checkAgent = opts.checkAgent || null;
  const onEvent = typeof opts.onEvent === "function" ? opts.onEvent : null;

  const rules = {
    downloads_watcher: {
      id: "downloads_watcher",
      enabled: true,
      title: "Smart Downloads (nowe pliki w Pobranych)",
    },
    disk_low: {
      id: "disk_low",
      enabled: true,
      title: "Strażnik wolnego miejsca na dysku",
    },
    ollama_health: {
      id: "ollama_health",
      enabled: true,
      title: "Monitoring lokalnej Ollama",
    },
    agent_health: {
      id: "agent_health",
      enabled: true,
      title: "Monitoring lokalnego agenta JARVIS :3230",
    },
  };

  let events = [];
  const undoMoves = new Map();
  let seenFiles = new Set();
  let seededDownloads = false;
  let lastOllamaOnline = null;
  let lastAgentOnline = null;
  const lastCooldownAt = new Map();
  let timer = null;

  function pushEvent(evt) {
    const full = {
      id: `evt_${nodeCrypto.randomBytes(5).toString("hex")}`,
      at: nowFn(),
      acknowledged: false,
      ...evt,
    };
    events = [full, ...events].slice(0, 50);
    if (onEvent) {
      try {
        onEvent(full);
      } catch {
        /* ignore subscriber error */
      }
    }
    return full;
  }

  function cooldownReady(key) {
    const last = lastCooldownAt.get(key) || 0;
    const t = nowFn();
    if (t - last < cooldownMs) return false;
    lastCooldownAt.set(key, t);
    return true;
  }

  async function scanDownloads(emitList) {
    if (!rules.downloads_watcher.enabled) return;
    let entries;
    try {
      if (!fs.existsSync(downloadsDir)) return;
      entries = fs.readdirSync(downloadsDir, { withFileTypes: true });
    } catch {
      return;
    }

    const current = new Set();
    for (const ent of entries) {
      if (!ent || !ent.name || !isSafeSingleFileName(ent.name)) continue;
      if (INCOMPLETE_DOWNLOAD_RE.test(ent.name)) continue;
      const fullPath = path.join(downloadsDir, ent.name);
      let st;
      try {
        st = fs.lstatSync(fullPath);
      } catch {
        continue;
      }
      if (!st.isFile() || st.isSymbolicLink()) continue;
      current.add(ent.name);

      if (seededDownloads && !seenFiles.has(ent.name)) {
        const category = classifyDownloadFile(ent.name);
        const folder = categoryFolderName(category);
        emitList.push(
          pushEvent({
            kind: "download_new",
            severity: "info",
            ruleId: "downloads_watcher",
            title: `Nowy plik w Pobranych: ${ent.name}`,
            detail: `Rozpoznano kategorię „${category}” (${Math.max(1, Math.round(st.size / 1024))} KB).`,
            suggestedAction: `Przenieś do folderu ${folder}`,
            payload: {
              fileName: ent.name,
              filePath: fullPath,
              category,
              targetFolder: folder,
              bytes: st.size,
            },
          }),
        );
      }
    }

    seenFiles = current;
    seededDownloads = true;
  }

  async function scanNow() {
    const emitted = [];
    await scanDownloads(emitted);

    if (rules.disk_low.enabled && typeof checkDisk === "function") {
      try {
        const freePct = await checkDisk();
        if (typeof freePct === "number" && Number.isFinite(freePct) && freePct < diskLowThresholdPct) {
          if (cooldownReady("disk_low")) {
            emitted.push(
              pushEvent({
                kind: "disk_low",
                severity: "warn",
                ruleId: "disk_low",
                title: `Mało wolnego miejsca na dysku (${freePct}%)`,
                detail: `Wolne miejsce spadło poniżej progu ${diskLowThresholdPct}%. Sprawdź największe pliki w Pobranych lub cache.`,
                payload: { freePercent: freePct, threshold: diskLowThresholdPct },
              }),
            );
          }
        }
      } catch {
        /* ignore probe failure */
      }
    }

    if (rules.ollama_health.enabled && typeof checkOllama === "function") {
      try {
        const res = await checkOllama();
        const online = res === true || res?.status === "online";
        if (lastOllamaOnline === true && !online && cooldownReady("ollama_offline")) {
          emitted.push(
            pushEvent({
              kind: "ollama_offline",
              severity: "warn",
              ruleId: "ollama_health",
              title: "Lokalna Ollama przeszła w tryb offline",
              detail: "Usługa 127.0.0.1:11434 przestała odpowiadać. Sprawdź `systemctl status ollama` lub uruchom `ollama serve`.",
            }),
          );
        } else if (lastOllamaOnline === false && online) {
          emitted.push(
            pushEvent({
              kind: "ollama_online",
              severity: "ok",
              ruleId: "ollama_health",
              title: "Lokalna Ollama znów online",
              detail: "Lokalny serwer modeli wznowił działanie.",
            }),
          );
        }
        lastOllamaOnline = online;
      } catch {
        /* ignore */
      }
    }

    if (rules.agent_health.enabled && typeof checkAgent === "function") {
      try {
        const res = await checkAgent();
        const online = res === true || res === "online" || res?.status === "online";
        if (lastAgentOnline === true && !online && cooldownReady("agent_offline")) {
          emitted.push(
            pushEvent({
              kind: "agent_offline",
              severity: "info",
              ruleId: "agent_health",
              title: "Lokalny agent JARVIS :3230 rozłączony",
              detail: "Mostek Dual-Cortex (:3230) przestał odpowiadać na health-check.",
            }),
          );
        } else if (lastAgentOnline === false && online) {
          emitted.push(
            pushEvent({
              kind: "agent_online",
              severity: "ok",
              ruleId: "agent_health",
              title: "Lokalny agent JARVIS :3230 online",
              detail: "Połączenie z lokalnym mostkiem przywrócone.",
            }),
          );
        }
        lastAgentOnline = online;
      } catch {
        /* ignore */
      }
    }

    return { ok: true, emitted, totalEvents: events.length };
  }

  function organizeDownloadFile({ fileName, category } = {}) {
    if (!isSafeSingleFileName(fileName)) {
      return { ok: false, error: "Nieprawidłowa nazwa pliku (dozwolona wyłącznie nazwa bez ścieżki)." };
    }
    const realDownloads = fs.existsSync(downloadsDir) ? fs.realpathSync(downloadsDir) : path.resolve(downloadsDir);
    const src = path.join(realDownloads, fileName);
    let st;
    try {
      st = fs.lstatSync(src);
    } catch {
      return { ok: false, error: `Plik „${fileName}” nie istnieje w Pobranych.` };
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      return { ok: false, error: "Organizować można wyłącznie zwykłe pliki (bez symlinków)." };
    }

    const chosenCategory = category || classifyDownloadFile(fileName);
    const folder = categoryFolderName(chosenCategory);
    const destDir = path.join(realDownloads, folder);
    const dest = path.join(destDir, fileName);

    const relDest = path.relative(realDownloads, dest);
    if (relDest.startsWith("..") || path.isAbsolute(relDest)) {
      return { ok: false, error: "Docelowa ścieżka wychodzi poza katalog Pobrane." };
    }
    if (fs.existsSync(dest)) {
      return { ok: false, error: `Plik docelowy „${folder}/${fileName}” już istnieje — przerwano, by nic nie nadpisać.` };
    }

    fs.mkdirSync(destDir, { recursive: true });
    fs.renameSync(src, dest);
    seenFiles.delete(fileName);

    const undoId = `undo_${nodeCrypto.randomBytes(5).toString("hex")}`;
    undoMoves.set(undoId, { undoId, fileName, from: src, to: dest, at: nowFn() });

    return {
      ok: true,
      undoId,
      fileName,
      category: chosenCategory,
      folder,
      from: src,
      to: dest,
    };
  }

  function undoOrganize(undoId) {
    const rec = undoMoves.get(String(undoId || ""));
    if (!rec) {
      return { ok: false, error: "Brak zapisanej operacji przeniesienia do cofnięcia." };
    }
    if (!fs.existsSync(rec.to)) {
      return { ok: false, error: `Przeniesiony plik nie znajduje się już w ${rec.to}.` };
    }
    if (fs.existsSync(rec.from)) {
      return { ok: false, error: `W lokalizacji źródłowej ${rec.from} istnieje już plik — przerwano cofanie.` };
    }
    fs.renameSync(rec.to, rec.from);
    undoMoves.delete(rec.undoId);
    seenFiles.add(rec.fileName);
    return {
      ok: true,
      fileName: rec.fileName,
      restoredTo: rec.from,
    };
  }

  function setRuleEnabled(ruleId, enabled) {
    const rule = rules[String(ruleId || "")];
    if (!rule) return { ok: false, error: `Nieznana reguła: ${ruleId}` };
    rule.enabled = Boolean(enabled);
    return { ok: true, rule: { ...rule } };
  }

  function acknowledgeEvent(eventId) {
    const target = events.find((e) => e.id === eventId);
    if (!target) return { ok: false, error: "Nie znaleziono zdarzenia." };
    target.acknowledged = true;
    return { ok: true, event: { ...target } };
  }

  function getStatus() {
    return {
      ok: true,
      running: Boolean(timer),
      downloadsDir,
      rules: Object.values(rules).map((r) => ({ ...r })),
      events: events.map((e) => ({ ...e })),
      undoableMoves: Array.from(undoMoves.values()).slice(-10),
    };
  }

  function start() {
    if (timer) return;
    void scanNow();
    timer = setInterval(() => {
      void scanNow();
    }, pollIntervalMs);
    if (typeof timer.unref === "function") timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    start,
    stop,
    scanNow,
    organizeDownloadFile,
    undoOrganize,
    setRuleEnabled,
    acknowledgeEvent,
    getStatus,
  };
}

module.exports = {
  createDesktopEventEngine,
  classifyDownloadFile,
  categoryFolderName,
};
