"use strict";

/**
 * JARVIS 7.0 — Aktywny Strażnik Katalogu ~/Pobrane i ~/Pulpit (inotify + FTS5)
 *
 * Lekki obserwator `fs.watch` reagujący na nowe pliki pobrane na Ubuntu:
 *  - ignoruje pliki ukryte, tymczasowe (`.part`, `.crdownload`, `.tmp`, `.swp`, `.bak`, `~`) oraz wrażliwe,
 *  - stosuje debounce stabilizacji zapisu (czy rozmiar pliku przestał rosnąć),
 *  - klasyfikuje plik (G-code 3D, PDF, tabela danych, schemat KiCad, obraz PCB, tekst/kod),
 *  - automatycznie indeksuje obsługiwane pliki w lokalnej bazie SQLite FTS5 (`docBrain.indexSingleFile`),
 *  - utrzymuje bufor kołowy 15 ostatnich zdarzeń i emituje powiadomienie do UI.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const TEMP_NAME_RE = /(^\.|\.(part|crdownload|tmp|temp|swp|swo|bak|download)$|~$)/i;
const MAX_RECENT_EVENTS = 15;

function defaultWatchDirs() {
  const home = os.homedir();
  const names = ["Pobrane", "Downloads", "Pulpit", "Desktop"];
  const seen = new Set();
  const out = [];
  for (const name of names) {
    const p = path.join(home, name);
    try {
      if (!seen.has(p) && fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        seen.add(p);
        out.push(p);
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

function classifyDownloadedFile(filePath) {
  const name = path.basename(String(filePath || ""));
  const ext = path.extname(name).toLowerCase();
  if ([".gcode", ".gco", ".stl", ".3mf"].includes(ext)) {
    return {
      category: "gcode_3d",
      label: "Druk 3D / G-code",
      quickPrompt: `Przeanalizuj plik druku 3D „${name}” (${filePath}) pod kątem Anycubic Chiron: czas, temperatury, warstwy i ryzyka.`,
    };
  }
  if (ext === ".pdf") {
    return {
      category: "pdf_document",
      label: "Dokument PDF",
      quickPrompt: `Znajdź i streść najważniejsze informacje, parametry lub kwoty z nowego dokumentu PDF „${name}”.`,
    };
  }
  if ([".csv", ".tsv", ".json", ".xlsx"].includes(ext)) {
    return {
      category: "spreadsheet_data",
      label: "Tabela / Dane",
      quickPrompt: `Przeanalizuj strukturę i najważniejsze wnioski z pliku danych „${name}” (${filePath}).`,
    };
  }
  if ([".kicad_sch", ".kicad_pcb", ".net"].includes(ext)) {
    return {
      category: "circuit_eda",
      label: "Schemat KiCad / PCB",
      quickPrompt: `Sprawdź nowy schemat elektroniczny „${name}” (${filePath}) i przygotuj listę komponentów BOM oraz uwagi bezpieczeństwa.`,
    };
  }
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) {
    return {
      category: "image_visual",
      label: "Obraz / Zrzut",
      quickPrompt: `Obejrzyj obraz „${name}” (${filePath}) i opisz dokładnie, co się na nim znajduje.`,
    };
  }
  return {
    category: "text_code",
    label: "Dokument / Kod",
    quickPrompt: `Podsumuj zawartość nowego pliku „${name}” (${filePath}).`,
  };
}

function createDownloadsGuardian(opts = {}) {
  const watchDirs = Array.isArray(opts.watchDirs) ? opts.watchDirs : defaultWatchDirs();
  const docBrain = opts.docBrain || null;
  const onEvent = typeof opts.onEvent === "function" ? opts.onEvent : null;
  const debounceMs = Math.max(20, Number(opts.debounceMs) || 900);
  const isSensitivePath =
    typeof opts.isSensitivePath === "function"
      ? opts.isSensitivePath
      : (docBrain && typeof docBrain.isSensitivePath === "function" ? docBrain.isSensitivePath : () => false);

  let running = false;
  let watchers = [];
  const pendingTimers = new Map();
  const lastSizeMap = new Map();
  const seenSignatures = new Map();
  const recent = [];

  function clearPending() {
    for (const t of pendingTimers.values()) {
      clearTimeout(t);
    }
    pendingTimers.clear();
  }

  async function processCandidate(fullPath, attempt = 0) {
    if (!running) return;
    const name = path.basename(fullPath);
    if (!name || TEMP_NAME_RE.test(name) || isSensitivePath(fullPath)) return;

    let st;
    try {
      st = fs.statSync(fullPath);
    } catch {
      lastSizeMap.delete(fullPath);
      return;
    }
    if (!st.isFile() || st.size <= 0) return;

    // Stabilizacja rozmiaru (czekaj aż przeglądarka skończy zapisywać plik)
    const prevSize = lastSizeMap.get(fullPath);
    if (prevSize !== undefined && prevSize !== st.size && attempt < 4) {
      lastSizeMap.set(fullPath, st.size);
      const retryTimer = setTimeout(() => {
        pendingTimers.delete(fullPath);
        void processCandidate(fullPath, attempt + 1);
      }, debounceMs);
      pendingTimers.set(fullPath, retryTimer);
      return;
    }
    lastSizeMap.delete(fullPath);

    const sig = `${st.size}:${Math.round(st.mtimeMs)}`;
    if (seenSignatures.get(fullPath) === sig) return;
    seenSignatures.set(fullPath, sig);

    const meta = classifyDownloadedFile(fullPath);
    let indexed = false;
    let snippet = "";
    if (docBrain && typeof docBrain.indexSingleFile === "function") {
      try {
        const res = await docBrain.indexSingleFile(fullPath);
        if (res && res.ok && res.indexed) {
          indexed = true;
          snippet = String(res.snippet || "").slice(0, 140);
        }
      } catch {
        indexed = false;
      }
    }

    const entry = {
      id: `dl_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
      name,
      path: fullPath,
      dir: path.dirname(fullPath),
      size: st.size,
      category: meta.category,
      label: meta.label,
      quickPrompt: meta.quickPrompt,
      indexed,
      snippet,
      detectedAt: Date.now(),
    };
    recent.unshift(entry);
    if (recent.length > MAX_RECENT_EVENTS) recent.length = MAX_RECENT_EVENTS;
    if (onEvent) {
      try { onEvent(entry); } catch { /* ignore */ }
    }
  }

  function scheduleFile(dirPath, filename) {
    if (!running || !filename) return;
    const rawName = String(filename);
    if (TEMP_NAME_RE.test(rawName)) return;
    const fullPath = path.join(dirPath, rawName);
    if (isSensitivePath(fullPath)) return;

    const prevTimer = pendingTimers.get(fullPath);
    if (prevTimer) clearTimeout(prevTimer);

    try {
      const st = fs.statSync(fullPath);
      if (st.isFile()) lastSizeMap.set(fullPath, st.size);
    } catch {
      /* plik mógł właśnie zostać przeniesiony/usunięty */
    }

    const timer = setTimeout(() => {
      pendingTimers.delete(fullPath);
      void processCandidate(fullPath, 0);
    }, debounceMs);
    pendingTimers.set(fullPath, timer);
  }

  function start() {
    if (running) return status();
    running = true;
    watchers = [];
    for (const dir of watchDirs) {
      try {
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
        const w = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
          scheduleFile(dir, filename);
        });
        w.on("error", () => {
          /* odporność na usunięcie katalogu w trakcie pracy */
        });
        watchers.push(w);
      } catch {
        /* brak uprawnień lub limit inotify */
      }
    }
    return status();
  }

  function stop() {
    running = false;
    clearPending();
    for (const w of watchers) {
      try { w.close(); } catch { /* ignore */ }
    }
    watchers = [];
    return status();
  }

  function status() {
    return {
      ok: true,
      running,
      watchedDirs: watchDirs.slice(),
      activeWatchers: watchers.length,
      recent: recent.slice(),
    };
  }

  return {
    start,
    stop,
    status,
    classifyDownloadedFile,
  };
}

module.exports = {
  createDownloadsGuardian,
  classifyDownloadedFile,
  defaultWatchDirs,
  TEMP_NAME_RE,
};
