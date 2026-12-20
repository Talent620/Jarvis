"use strict";

/**
 * JARVIS 7.0 — 1-Klik Instalator i Parowanie Wtyczki BrowserBridge (:47823)
 *
 * - Kopiuje rozpakowaną wtyczkę z `extension/browser-bridge/` do `~/.config/jarvis/browser-extension/jarvis-bridge/`
 *   (dla Chromium / Chrome / Brave -> Załaduj rozpakowane).
 * - Buduje pełnoprawne archiwum ZIP/XPI `jarvis-bridge-firefox.xpi` czystym kodem Node (zero zewnętrznego `zip`)
 *   dla Firefoxa na Ubuntu (`about:debugging#/runtime/this-firefox`).
 * - Wykrywa zainstalowane przeglądarki i generuje jednorazowy 6-cyfrowy kod parowania WebSocket.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");

const EXTENSION_FILES = [
  "manifest.json",
  "background.js",
  "content.js",
  "options.html",
  "options.js",
];

// Tabela CRC32 (IEEE 802.3) do poprawnego archiwum ZIP/XPI
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Buduje poprawny bufor ZIP (deflate) w czystym Node.js (zero zależności zewnętrznych).
 */
function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const item of entries) {
    const nameBuf = Buffer.from(String(item.name || "").replace(/\\/g, "/"), "utf8");
    const dataBuf = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data || ""), "utf8");
    const crc = crc32(dataBuf);
    const compressed = zlib.deflateRawSync(dataBuf, { level: 6 });

    // Local File Header (30 B + nazwa)
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0x0800, 6); // UTF-8
    lh.writeUInt16LE(8, 8); // method: deflate
    lh.writeUInt16LE(0, 10); // mod time
    lh.writeUInt16LE(0x5421, 12); // mod date
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compressed.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, compressed);

    // Central Directory Header (46 B + nazwa)
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4); // version made by
    ch.writeUInt16LE(20, 6); // version needed
    ch.writeUInt16LE(0x0800, 8); // UTF-8
    ch.writeUInt16LE(8, 10); // method: deflate
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x5421, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compressed.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);

    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function detectInstalledBrowsers() {
  const candidates = [
    { id: "firefox", bin: "firefox", label: "Firefox", loadHint: "about:debugging#/runtime/this-firefox" },
    { id: "chromium", bin: "chromium", label: "Chromium", loadHint: "chrome://extensions" },
    { id: "chrome", bin: "google-chrome", label: "Google Chrome", loadHint: "chrome://extensions" },
    { id: "brave", bin: "brave-browser", label: "Brave", loadHint: "brave://extensions" },
  ];
  const found = [];
  for (const c of candidates) {
    try {
      const localPath = path.join(os.homedir(), ".local", "bin", c.bin);
      if (fs.existsSync(localPath)) {
        found.push({ ...c, path: localPath });
        continue;
      }
      const p = execFileSync("which", [c.bin], { encoding: "utf8", timeout: 1200, stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (p) found.push({ ...c, path: p.split(/\r?\n/)[0] });
    } catch {
      /* brak przeglądarki */
    }
  }
  return found;
}

function installBrowserExtensionPackage(opts = {}) {
  const sourceDir = opts.sourceDir || path.resolve(__dirname, "..", "extension", "browser-bridge");
  const targetRoot = opts.targetRoot || path.join(os.homedir(), ".config", "jarvis", "browser-extension");
  const unpackedDir = path.join(targetRoot, "jarvis-bridge");
  const firefoxXpiPath = path.join(targetRoot, "jarvis-bridge-firefox.xpi");

  if (!fs.existsSync(path.join(sourceDir, "manifest.json"))) {
    return { ok: false, error: `Brak plików źródłowych wtyczki w: ${sourceDir}` };
  }

  fs.mkdirSync(unpackedDir, { recursive: true, mode: 0o700 });
  const zipEntries = [];

  for (const fname of EXTENSION_FILES) {
    const src = path.join(sourceDir, fname);
    if (!fs.existsSync(src)) continue;
    const data = fs.readFileSync(src);
    fs.writeFileSync(path.join(unpackedDir, fname), data, { mode: 0o600 });
    zipEntries.push({ name: fname, data });
  }

  const xpiBuf = buildZipBuffer(zipEntries);
  fs.writeFileSync(firefoxXpiPath, xpiBuf, { mode: 0o600 });

  return {
    ok: true,
    targetRoot,
    unpackedDir,
    firefoxXpiPath,
    xpiBytes: xpiBuf.length,
    filesCount: zipEntries.length,
    detectedBrowsers: detectInstalledBrowsers(),
    wsUrl: "ws://127.0.0.1:47823",
  };
}

async function prepareAndPairBrowserBridge(opts = {}) {
  const pkg = installBrowserExtensionPackage(opts);
  if (!pkg.ok) return pkg;
  let pairingCode = "";
  let expiresAt = 0;
  let wsUrl = pkg.wsUrl;
  if (opts.browserBridge && typeof opts.browserBridge.command === "function") {
    try {
      let pairRes = await opts.browserBridge.command({ action: "pair" });
      if (!pairRes || !pairRes.ok) {
        pairRes = await opts.browserBridge.command({ action: "pair:start" });
      }
      if (pairRes && pairRes.ok) {
        pairingCode = String(pairRes.code || pairRes.pairingCode || "");
        expiresAt = Number(pairRes.expiresAt || 0);
        if (pairRes.wsUrl) wsUrl = String(pairRes.wsUrl);
      }
    } catch {
      /* parowanie można ponowić ręcznie */
    }
  }
  return {
    ...pkg,
    wsUrl,
    pairingCode,
    expiresAt,
  };
}

module.exports = {
  buildZipBuffer,
  crc32,
  detectInstalledBrowsers,
  installBrowserExtensionPackage,
  prepareAndPairBrowserBridge,
};
