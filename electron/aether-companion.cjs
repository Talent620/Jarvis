// === JARVIS AETHER OMNIVERSE · AetherDesktopCompanion & 5-Poziomowy Element Locator (Etap A4) ===
// Łączy:
//  - 7 trybów obecności Companion (DOCKED, FOLLOW_ACTIVE_WINDOW, FOLLOW_TARGET, FLOATING, MINIMAL, HIDDEN, FOCUS)
//  - 5-poziomowy AetherElementLocator:
//      Level 1: Internal JARVIS DOM
//      Level 2: Browser Extension (Firefox / Chromium Bridge WebSocket)
//      Level 3: Firefox Native Messaging Host
//      Level 4: Linux Accessibility (AT-SPI2 przez ui-tree.cjs)
//      Level 5: Lokalny Opt-In OCR (Tesseract w RAM, zero zapisu na dysk, twarda blokada prywatności)
//  - Zasada 14.7: Wskazywanie NIGDY nie klika (`clicked: false`).

const { execFile } = require("node:child_process");
const path = require("node:path");
const {
  computeOverlayGeometry,
  isConfidentialSurface,
  resolveGhostBackend,
} = require("./ghost-overlay.cjs");

const COMPANION_MODES = [
  "DOCKED",
  "FOLLOW_ACTIVE_WINDOW",
  "FOLLOW_TARGET",
  "FLOATING",
  "MINIMAL",
  "HIDDEN",
  "FOCUS",
];

const ORDINAL_MAP_PL = [
  { re: /(?:^|\s)(?:pierwsz[yaeąę]|1\.?)(?=$|\s)/i, idx: 0 },
  { re: /(?:^|\s)(?:drug[iaieąę]|2\.?)(?=$|\s)/i, idx: 1 },
  { re: /(?:^|\s)(?:trzeci[aeąę]?|3\.?)(?=$|\s)/i, idx: 2 },
  { re: /(?:^|\s)(?:czwart[yaeąę]|4\.?)(?=$|\s)/i, idx: 3 },
  { re: /(?:^|\s)(?:pi[aą]t[yaeąę]|5\.?)(?=$|\s)/i, idx: 4 },
];

/**
 * Ekstrahuje właściwe zapytanie tekstowe oraz opcjonalny indeks porządkowy z poleceń PL:
 * np. "Pokaż palcem link Dokumentacja" -> { query: "Dokumentacja", ordinalIndex: null }
 *     "Znajdź trzecią pozycję" -> { query: "", ordinalIndex: 2 }
 */
function parseLocateQueryPl(raw) {
  let clean = String(raw || "").trim();
  let ordinalIndex = null;
  for (const item of ORDINAL_MAP_PL) {
    if (item.re.test(clean)) {
      ordinalIndex = item.idx;
      clean = clean.replace(item.re, " ").trim();
      break;
    }
  }
  clean = clean
    .replace(/^(?:poka[żz](?:\s+palcem)?|wska[żz](?:\s+palcem)?|znajd[źz]|pod[śs]wietl|gdzie\s+(?:jest|mam\s+klikn[aą][ćc]))\s+/i, "")
    .replace(/^(?:link|przycisk|pole\s+wyszukiwania|s[łl]owo|element|fragment(?:\s+kodu)?|pozycj[eęa])(?:\s+|$)/i, "")
    .replace(/[„”"']/g, "")
    .trim();
  return { query: clean, ordinalIndex };
}

/**
 * Lokalny parser Tesseract TSV dla zrzutu przekazanego wyłącznie w RAM (zero plików na dysku).
 */
function parseTesseractTsv(tsvText, query) {
  const lines = String(tsvText || "").split(/\r?\n/).slice(1);
  const qLower = String(query || "").toLowerCase().trim();
  const matches = [];
  for (const line of lines) {
    const cols = line.split("\t");
    if (cols.length < 12) continue;
    const conf = Number(cols[10]);
    const text = String(cols[11] || "").trim();
    if (!text || !Number.isFinite(conf) || conf < 35) continue;
    if (!qLower || text.toLowerCase().includes(qLower)) {
      const left = Number(cols[6]) || 0;
      const top = Number(cols[7]) || 0;
      const width = Number(cols[8]) || 0;
      const height = Number(cols[9]) || 0;
      if (width > 2 && height > 2) {
        matches.push({ label: text, role: "ocr-word", x: left, y: top, width, height, confidence: Math.min(0.95, conf / 100) });
      }
    }
  }
  return matches;
}

let cachedTesseractLangSpec = null;

function detectInstalledTesseractLangs() {
  if (cachedTesseractLangSpec) return Promise.resolve(cachedTesseractLangSpec);
  return new Promise((resolve) => {
    execFile("tesseract", ["--list-langs"], { timeout: 2500 }, (err, stdout) => {
      if (err) {
        cachedTesseractLangSpec = { langArg: "eng", hasPol: false, warning: "Brak odpowiedzi `tesseract --list-langs` — fallback na eng." };
        resolve(cachedTesseractLangSpec);
        return;
      }
      const langs = String(stdout || "")
        .split(/\r?\n/)
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l && !l.startsWith("list of available"));
      const hasPol = langs.includes("pol");
      const hasEng = langs.includes("eng");
      const langArg = hasPol && hasEng ? "pol+eng" : hasPol ? "pol" : "eng";
      cachedTesseractLangSpec = {
        langArg,
        hasPol,
        warning: hasPol ? "" : "Brak pakietu `tesseract-ocr-pol` — używam `eng`.",
      };
      resolve(cachedTesseractLangSpec);
    });
  });
}

async function defaultRunTesseractBuffer(pngBuffer, timeoutMs = 5500) {
  const safeTimeoutMs = Math.max(1500, Math.min(6000, Number(timeoutMs) || 5500));
  const langInfo = await detectInstalledTesseractLangs();
  return new Promise((resolve) => {
    const proc = execFile(
      "tesseract",
      ["stdin", "stdout", "-l", langInfo.langArg, "--oem", "1", "--psm", "11", "tsv"],
      {
        timeout: safeTimeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, OMP_THREAD_LIMIT: "2" },
      },
      (err, stdout) => {
        if (err) {
          resolve({ ok: false, tsv: "", lang: langInfo.langArg, warning: langInfo.warning, error: err.message });
          return;
        }
        resolve({ ok: true, tsv: String(stdout || ""), lang: langInfo.langArg, warning: langInfo.warning });
      },
    );
    if (proc.stdin) {
      proc.stdin.end(pngBuffer);
    }
  });
}

function createAetherCompanionController(deps = {}) {
  const ghostOverlay = deps.ghostOverlay || null;
  const uiTree = deps.uiTree || null;
  const browserBridge = deps.browserBridge || null;
  const screenApi = deps.screen || null;
  const getActiveWindow = deps.getActiveWindow || (async () => ({ title: "" }));
  const captureScreenBuffer = deps.captureScreenBuffer || null;
  const runTesseract = deps.runTesseract || defaultRunTesseractBuffer;
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;

  let enabled = true;
  let mode = "DOCKED";
  let form = "SYNTH";
  let floatingPos = { x: 1720, y: 840 };
  let lastPointer = null;

  function status() {
    const overlayCap = resolveGhostBackend({ platform, env });
    return {
      enabled,
      mode,
      form,
      floatingPos,
      overlaySupported: overlayCap.supported,
      overlayMode: overlayCap.mode,
      overlayBackend: overlayCap.backend,
      lastPointer,
    };
  }

  function setMode(nextMode, opts = {}) {
    if (!COMPANION_MODES.includes(nextMode)) {
      return { ok: false, error: `Nieznany tryb Aether Companion: ${nextMode}` };
    }
    mode = nextMode;
    if (opts.form === "SYNTH" || opts.form === "CORE" || opts.form === "HUMAN") {
      form = opts.form;
    }
    if (opts.floatingPos && Number.isFinite(Number(opts.floatingPos.x)) && Number.isFinite(Number(opts.floatingPos.y))) {
      floatingPos = { x: Number(opts.floatingPos.x), y: Number(opts.floatingPos.y) };
    }
    if (mode === "HIDDEN" && ghostOverlay) {
      ghostOverlay.hideImmediate("companion-hidden");
    }
    return { ok: true, ...status() };
  }

  function disableAll() {
    enabled = false;
    mode = "HIDDEN";
    lastPointer = null;
    if (ghostOverlay) {
      ghostOverlay.hideImmediate("companion-disabled-by-owner");
      ghostOverlay.setEnabled(false);
    }
    return { ok: true, disabled: true, ...status() };
  }

  function enableAll() {
    enabled = true;
    if (mode === "HIDDEN") mode = "DOCKED";
    if (ghostOverlay) {
      ghostOverlay.setEnabled(true);
    }
    return { ok: true, enabled: true, ...status() };
  }

  function clearPointer() {
    lastPointer = null;
    if (ghostOverlay) {
      ghostOverlay.hideImmediate("pointer-cleared");
    }
    return { ok: true };
  }

  /**
   * 5-poziomowy lokalizator elementów pulpitu + wskazanie palcem (NIGDY nie klika).
   */
  async function locateAndPoint(rawQuery, opts = {}) {
    if (!enabled) {
      return { found: false, clicked: false, blocked: true, reason: "Desktop Companion jest wyłączony przez właściciela." };
    }

    const activeWin = await Promise.resolve(getActiveWindow()).catch(() => ({ title: "" }));
    const winTitle = String(opts.windowTitle || activeWin?.title || "");
    if (isConfidentialSurface({ windowTitle: winTitle, targetLabel: rawQuery })) {
      if (ghostOverlay) ghostOverlay.hideImmediate("confidential-surface");
      return {
        found: false,
        clicked: false,
        blocked: true,
        level: 0,
        source: "none",
        reason: "Twarda blokada prywatności: aktywne okno dotyczy haseł, autoryzacji lub systemu Polkit.",
      };
    }

    const parsed = parseLocateQueryPl(rawQuery);
    const displays = screenApi?.getAllDisplays?.() || [{ id: 0, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }];
    let resolved = null;

    // LEVEL 1: Internal JARVIS DOM (przekazany bezpośrednio z renderera JARVIS)
    if (Array.isArray(opts.internalDomTargets) && opts.internalDomTargets.length > 0) {
      const qL = parsed.query.toLowerCase();
      const hits = opts.internalDomTargets.filter((t) => !qL || String(t.label || "").toLowerCase().includes(qL));
      const pick = parsed.ordinalIndex !== null ? hits[parsed.ordinalIndex] : hits[0];
      if (pick) {
        resolved = {
          found: true,
          ambiguous: parsed.ordinalIndex === null && hits.length > 1 && Boolean(qL),
          clicked: false,
          level: 1,
          source: "jarvis-dom",
          label: pick.label,
          role: pick.role || "ui-element",
          coordSpace: "display_dip",
          rect: pick.rect,
          centerDesktop: { x: pick.rect.x + pick.rect.width / 2, y: pick.rect.y + pick.rect.height / 2 },
          reliable: true,
          confidence: 0.99,
          candidates: hits.slice(0, 5).map((h) => ({
            label: h.label,
            role: h.role || "ui-element",
            centerDesktop: { x: h.rect.x + h.rect.width / 2, y: h.rect.y + h.rect.height / 2 },
          })),
        };
      }
    }

    // LEVEL 2 & 3: Firefox / Chromium Browser Extension (WebSocket / Native Messaging)
    if (!resolved && browserBridge && typeof browserBridge.command === "function") {
      try {
        const extRes = await browserBridge.command({
          action: "aether_locate",
          query: parsed.query,
          ordinalIndex: parsed.ordinalIndex,
          ttlMs: opts.ttlMs || 5000,
        });
        if (extRes && extRes.ok && extRes.data && extRes.data.found && extRes.data.picked) {
          const pk = extRes.data.picked;
          const m = extRes.data.metrics || {};
          const reliable = Number.isFinite(Number(m.winScreenX)) && Number.isFinite(Number(m.winScreenY));
          if (reliable) {
            const dx = Number(m.winScreenX) + Number(m.chromeOffsetX || 0) + pk.rect.x;
            const dy = Number(m.winScreenY) + Number(m.chromeOffsetY || 0) + pk.rect.y;
            resolved = {
              found: true,
              ambiguous: Boolean(extRes.data.ambiguous),
              clicked: false,
              level: extRes.viaNativeMessaging ? 3 : 2,
              source: extRes.viaNativeMessaging ? "firefox-native" : "firefox-ext",
              label: pk.label,
              role: pk.role || "link",
              coordSpace: "display_dip",
              rect: { x: Math.round(dx), y: Math.round(dy), width: pk.rect.width, height: pk.rect.height },
              centerDesktop: { x: Math.round(dx + pk.rect.width / 2), y: Math.round(dy + pk.rect.height / 2) },
              reliable: true,
              confidence: 0.96,
              candidates: (extRes.data.candidates || []).slice(0, 5),
            };
          }
        }
      } catch {
        /* fallback do AT-SPI2 */
      }
    }

    // LEVEL 4: Linux Accessibility AT-SPI2 (lub Windows UIA)
    const queryAtspiFn = uiTree && (typeof uiTree.inspectActiveWindow === "function" ? uiTree.inspectActiveWindow : uiTree.queryTree);
    if (!resolved && typeof queryAtspiFn === "function") {
      try {
        const tree = await queryAtspiFn.call(uiTree, { maxNodes: 160 });
        if (tree && tree.ok && Array.isArray(tree.nodes)) {
          const qL = parsed.query.toLowerCase();
          const safeNodes = tree.nodes.filter((n) => !n.isPassword);
          const hits = safeNodes.filter((n) => !qL || String(n.name || "").toLowerCase().includes(qL));
          const pick = parsed.ordinalIndex !== null ? hits[parsed.ordinalIndex] : hits[0];
          if (pick) {
            resolved = {
              found: true,
              ambiguous: parsed.ordinalIndex === null && hits.length > 1 && Boolean(qL),
              clicked: false,
              level: 4,
              source: "at-spi2",
              label: pick.name,
              role: pick.role,
              coordSpace: "desktop_physical",
              rect: { x: pick.x, y: pick.y, width: pick.width, height: pick.height },
              centerDesktop: { x: pick.centerX, y: pick.centerY },
              reliable: true,
              confidence: 0.92,
              candidates: hits.slice(0, 5).map((h) => ({
                label: h.name,
                role: h.role,
                centerDesktop: { x: h.centerX, y: h.centerY },
              })),
            };
          }
        }
      } catch {
        /* fallback do Opt-In OCR */
      }
    }

    // LEVEL 5: Lokalny Opt-In OCR (Tesseract w pamięci RAM — wymaga jawnej zgody optInVision=true)
    if (!resolved && opts.optInVision === true && typeof captureScreenBuffer === "function") {
      const captured = await captureScreenBuffer().catch(() => null);
      const pngBuf = Buffer.isBuffer(captured) ? captured : captured?.buffer || null;
      const capScale = Buffer.isBuffer(captured) ? 1 : Number(captured?.scale) || 1;
      const invScale = capScale > 0 ? 1 / capScale : 1;
      if (pngBuf) {
        const ocrRes = await runTesseract(pngBuf);
        if (ocrRes && ocrRes.ok) {
          const hits = parseTesseractTsv(ocrRes.tsv, parsed.query);
          const pick = parsed.ordinalIndex !== null ? hits[parsed.ordinalIndex] : hits[0];
          if (pick) {
            const rx = Math.round(pick.x * invScale);
            const ry = Math.round(pick.y * invScale);
            const rw = Math.round(pick.width * invScale);
            const rh = Math.round(pick.height * invScale);
            resolved = {
              found: true,
              ambiguous: parsed.ordinalIndex === null && hits.length > 1,
              clicked: false,
              level: 5,
              source: "local-ocr",
              label: pick.label,
              role: "ocr-text",
              coordSpace: "desktop_physical",
              rect: { x: rx, y: ry, width: rw, height: rh },
              centerDesktop: { x: Math.round(rx + rw / 2), y: Math.round(ry + rh / 2) },
              reliable: true,
              confidence: pick.confidence,
            };
          }
        }
      }
    }

    if (!resolved) {
      return {
        found: false,
        clicked: false,
        level: 5,
        source: "none",
        label: parsed.query || rawQuery,
        role: "unknown",
        coordSpace: "display_dip",
        rect: { x: 0, y: 0, width: 0, height: 0 },
        centerDesktop: { x: 0, y: 0 },
        reliable: false,
        confidence: 0,
        reason:
          "Nie odnaleziono pasującego elementu w DOM, rozszerzeniu przeglądarki ani AT-SPI2" +
          (opts.optInVision ? " (ani lokalnym OCR)." : " (lokalny zrzut OCR jest wyłączony domyślnie)."),
      };
    }

    lastPointer = resolved;

    // Jeżeli jednoznaczne trafienie (lub wybrano konkretny indeks), pokaż overlay wskazania IK palcem
    if (ghostOverlay && resolved.reliable && !resolved.ambiguous && mode !== "HIDDEN") {
      const geom = computeOverlayGeometry(
        {
          x: resolved.centerDesktop.x,
          y: resolved.centerDesktop.y,
          boxX: resolved.rect.x,
          boxY: resolved.rect.y,
          width: resolved.rect.width,
          height: resolved.rect.height,
          coordSpace: resolved.coordSpace,
        },
        displays,
      );
      await ghostOverlay.showTarget({
        x: resolved.centerDesktop.x,
        y: resolved.centerDesktop.y,
        boxX: resolved.rect.x,
        boxY: resolved.rect.y,
        width: resolved.rect.width,
        height: resolved.rect.height,
        coordSpace: resolved.coordSpace,
        label: resolved.label,
        source: resolved.source,
        confidence: resolved.confidence,
        plannedAction: "Wskazanie palcem (bez klikania)",
        approvalStatus: "confirmed",
        companionMode: mode,
        companionForm: mode === "MINIMAL" ? "CORE" : form,
        companionAnchor: mode === "FLOATING" ? floatingPos : { x: Math.max(80, geom.displayBounds.width - 140), y: Math.max(120, geom.displayBounds.height - 150) },
        ttlMs: opts.ttlMs || 5000,
      });
    }

    return resolved;
  }

  return {
    status,
    setMode,
    disableAll,
    enableAll,
    clearPointer,
    locateAndPoint,
    parseLocateQueryPl,
  };
}

module.exports = {
  COMPANION_MODES,
  createAetherCompanionController,
  parseLocateQueryPl,
  parseTesseractTsv,
  buildFirefoxNativeManifestFallback: (hostPath) => ({
    name: "jarvis_aether_bridge",
    description: "JARVIS AETHER Omniverse — Firefox Bridge",
    path: path.resolve(hostPath),
    type: "stdio",
    allowed_extensions: ["jarvis-bridge@jarvis.local"],
  }),
};
