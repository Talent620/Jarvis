"use strict";

// Loopback-only RFC 6455 WebSocket server for extension/browser-bridge (Chromium & Firefox MV3).
// Zero external dependencies (uses built-in Node http + crypto).
// Security invariants:
// - Binds strictly to 127.0.0.1 (default port 47823) and rejects non-loopback sockets.
// - Accepts ONLY chrome-extension:// and moz-extension:// Origin headers.
// - One-time 6-digit pairing code (120 s TTL, max 5 attempts, SHA-256 timingSafeEqual).
// - Persists session tokens exclusively as SHA-256 hashes on disk.

const http = require("node:http");
const nodeCrypto = require("node:crypto");
const awareness = require("./browser-awareness.cjs");
const fs = require("node:fs");
const path = require("node:path");

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const DEFAULT_PORT = 47823;

function sha256Buf(str) {
  return nodeCrypto.createHash("sha256").update(String(str), "utf8").digest();
}

function isLoopback(addr) {
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

function parseExtensionOrigin(origin) {
  const m = /^(chrome-extension|moz-extension):\/\/([a-zA-Z0-9_-]+)\/?$/i.exec(String(origin || "").trim());
  return m ? { scheme: m[1].toLowerCase(), extensionId: m[2] } : null;
}

function encodeWsTextFrame(text) {
  const payload = Buffer.from(String(text), "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let payloadLen = second & 0x7f;
    let headLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      const big = buffer.readBigUInt64BE(offset + 2);
      if (big > BigInt(2 * 1024 * 1024)) throw new Error("Frame exceeds 2 MiB limit");
      payloadLen = Number(big);
      headLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    const payload = Buffer.from(buffer.subarray(offset + headLen + maskLen, offset + totalLen));
    if (masked) {
      const mask = buffer.subarray(offset + headLen, offset + headLen + 4);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
    offset += totalLen;

    if (opcode === 0x8) {
      messages.push({ type: "close" });
    } else if (opcode === 0x9) {
      messages.push({ type: "ping", payload });
    } else if (opcode === 0x1) {
      messages.push({ type: "text", text: payload.toString("utf8") });
    }
  }
  return { messages, rest: buffer.subarray(offset) };
}

function createBrowserBridgeService({ storageDir, port = DEFAULT_PORT } = {}) {
  const tokensFile = storageDir ? path.join(storageDir, "browser-bridge-tokens.json") : null;
  let tokenRecords = [];
  if (tokensFile) {
    try {
      const parsed = JSON.parse(fs.readFileSync(tokensFile, "utf8"));
      if (Array.isArray(parsed)) tokenRecords = parsed;
    } catch {
      tokenRecords = [];
    }
  }

  function saveTokens() {
    if (!tokensFile) return;
    try {
      fs.mkdirSync(path.dirname(tokensFile), { recursive: true });
      fs.writeFileSync(tokensFile, JSON.stringify(tokenRecords, null, 2), { mode: 0o600 });
    } catch {
      /* ignore disk error */
    }
  }

  let activePair = null; // { hash, code, expiresAt, attempts }
  let activePeer = null; // { socket, browser, extensionId }
  let currentTab = null; // { tabId, url, title, updatedAt }
  let lastSelection = "";
  let seq = 0;
  const pending = new Map();
  let server = null;
  let listeningPort = port;

  function issuePairingCode() {
    const code = String(nodeCrypto.randomInt(0, 1_000_000)).padStart(6, "0");
    activePair = {
      code,
      hash: sha256Buf(code),
      expiresAt: Date.now() + 120_000,
      attempts: 0,
    };
    return { code, expiresAt: activePair.expiresAt, port: listeningPort };
  }

  function consumePairingCode(candidate) {
    if (!activePair || Date.now() > activePair.expiresAt) {
      activePair = null;
      return false;
    }
    activePair.attempts += 1;
    if (activePair.attempts > 5) {
      activePair = null;
      return false;
    }
    const ok = nodeCrypto.timingSafeEqual(activePair.hash, sha256Buf(String(candidate || "")));
    if (ok) activePair = null;
    return ok;
  }

  function issueToken(extensionId, browser) {
    const raw = nodeCrypto.randomBytes(32).toString("hex");
    const hash = sha256Buf(raw).toString("hex");
    tokenRecords = [
      ...tokenRecords.filter((r) => r.extensionId !== extensionId),
      { extensionId, browser, hash, createdAt: Date.now() },
    ];
    saveTokens();
    return raw;
  }

  function verifyToken(token, extensionId) {
    if (!/^[0-9a-f]{64}$/.test(String(token || ""))) return false;
    const h = sha256Buf(token);
    return tokenRecords.some(
      (r) => r.extensionId === extensionId && nodeCrypto.timingSafeEqual(Buffer.from(r.hash, "hex"), h),
    );
  }

  function sendJson(socket, obj) {
    if (!socket || socket.destroyed) return;
    try {
      socket.write(encodeWsTextFrame(JSON.stringify(obj)));
    } catch {
      /* socket closed */
    }
  }

  function detachSocket(socket) {
    if (activePeer && activePeer.socket === socket) {
      activePeer = null;
      for (const [id, entry] of pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error("Rozłączono wtyczkę BrowserBridge."));
        pending.delete(id);
      }
    }
  }

  function sendExtensionCommand(method, params, timeoutMs = 15_000) {
    if (!activePeer || activePeer.socket.destroyed) {
      return Promise.reject(new Error("Wtyczka JARVIS BrowserBridge nie jest połączona."));
    }
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Przekroczono czas odpowiedzi wtyczki (${method}).`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      sendJson(activePeer.socket, { type: "cmd", id, method, params });
    });
  }

  function ensureStarted() {
    if (server) return Promise.resolve(listeningPort);
    return new Promise((resolve) => {
      const srv = http.createServer((_req, res) => {
        res.writeHead(426, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Upgrade Required (JARVIS BrowserBridge)" }));
      });

      srv.on("upgrade", (req, socket) => {
        if (!isLoopback(socket.remoteAddress) || req.url !== "/bridge") {
          socket.destroy();
          return;
        }
        const ext = parseExtensionOrigin(req.headers.origin);
        const wsKey = req.headers["sec-websocket-key"];
        if (!ext || !wsKey) {
          socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
          socket.destroy();
          return;
        }

        const accept = nodeCrypto.createHash("sha1").update(wsKey + WS_GUID).digest("base64");
        socket.write(
          "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
        );

        let authenticated = false;
        let recvBuf = Buffer.alloc(0);
        const helloTimer = setTimeout(() => {
          if (!authenticated) socket.destroy();
        }, 8000);

        socket.on("data", (chunk) => {
          try {
            recvBuf = Buffer.concat([recvBuf, chunk]);
            if (recvBuf.length > 2.5 * 1024 * 1024) {
              socket.destroy();
              return;
            }
            const decoded = decodeWsFrames(recvBuf);
            recvBuf = decoded.rest;

            for (const frame of decoded.messages) {
              if (frame.type === "close") {
                socket.end();
                return;
              }
              if (frame.type === "ping") {
                const pong = Buffer.concat([Buffer.from([0x8a, frame.payload.length]), frame.payload]);
                socket.write(pong);
                continue;
              }
              if (frame.type !== "text") continue;

              let msg;
              try {
                msg = JSON.parse(frame.text);
              } catch {
                continue;
              }

              if (!authenticated) {
                if (msg?.type !== "hello") {
                  sendJson(socket, { type: "error", code: "bad_hello", message: "Expected hello" });
                  socket.end();
                  return;
                }
                const browser = msg.browser === "firefox" ? "firefox" : "chromium";
                if (msg.token && verifyToken(msg.token, ext.extensionId)) {
                  authenticated = true;
                  clearTimeout(helloTimer);
                  if (activePeer && activePeer.socket !== socket) activePeer.socket.destroy();
                  activePeer = { socket, browser, extensionId: ext.extensionId };
                  sendJson(socket, { type: "welcome", v: 1 });
                } else if (msg.pairCode && consumePairingCode(msg.pairCode)) {
                  authenticated = true;
                  clearTimeout(helloTimer);
                  const issued = issueToken(ext.extensionId, browser);
                  if (activePeer && activePeer.socket !== socket) activePeer.socket.destroy();
                  activePeer = { socket, browser, extensionId: ext.extensionId };
                  sendJson(socket, { type: "welcome", v: 1, token: issued });
                } else {
                  sendJson(socket, { type: "error", code: "unauthorized", message: "Nieprawidłowy lub wygasły kod parowania" });
                  socket.end();
                }
                continue;
              }

              if (msg?.type === "ping") {
                sendJson(socket, { type: "pong" });
              } else if (msg?.type === "result" && typeof msg.id === "number") {
                const entry = pending.get(msg.id);
                if (entry) {
                  pending.delete(msg.id);
                  clearTimeout(entry.timer);
                  if (msg.ok) entry.resolve(msg.data);
                  else entry.reject(new Error(msg.error || "Błąd wtyczki przeglądarki"));
                }
              } else if (msg?.type === "event") {
                if (msg.event === "tab") {
                  currentTab = {
                    tabId: msg.tabId,
                    url: String(msg.url || ""),
                    title: String(msg.title || ""),
                    updatedAt: Date.now(),
                  };
                } else if (msg.event === "selection") {
                  lastSelection = String(msg.text || "").slice(0, 20_000);
                }
              }
            }
          } catch {
            socket.destroy();
          }
        });

        socket.on("close", () => {
          clearTimeout(helloTimer);
          detachSocket(socket);
        });
        socket.on("error", () => {
          clearTimeout(helloTimer);
          detachSocket(socket);
        });
      });

      srv.on("error", () => {
        // Port occupied or unavailable — degrade gracefully without crashing Electron
        resolve(0);
      });

      srv.listen(port, "127.0.0.1", () => {
        const addr = srv.address();
        listeningPort = typeof addr === "object" && addr ? addr.port : port;
        server = srv;
        resolve(listeningPort);
      });
    });
  }

  async function command(payload = {}) {
    await ensureStarted();
    const action = String(payload.action || "status");
    if (action === "status") {
      return {
        ok: true,
        listening: Boolean(server),
        port: listeningPort,
        connected: Boolean(activePeer && !activePeer.socket.destroyed),
        browser: activePeer?.browser || null,
        extensionId: activePeer?.extensionId || null,
        pairedDevices: tokenRecords.map(({ hash: _h, ...rest }) => rest),
        currentTab,
        hasPairCode: Boolean(activePair && Date.now() < activePair.expiresAt),
        pairCode: activePair && Date.now() < activePair.expiresAt ? activePair.code : null,
        pairExpiresAt: activePair && Date.now() < activePair.expiresAt ? activePair.expiresAt : null,
        extensionPath:
          process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, "extension", "browser-bridge"))
            ? path.join(process.resourcesPath, "extension", "browser-bridge")
            : path.resolve(__dirname, "..", "extension", "browser-bridge"),
      };
    }
    if (action === "pair") {
      const p = issuePairingCode();
      return { ok: true, ...p };
    }
    if (action === "revoke") {
      tokenRecords = [];
      saveTokens();
      if (activePeer) {
        activePeer.socket.destroy();
        activePeer = null;
      }
      return { ok: true };
    }
    if (action === "tab_get") {
      const data = await sendExtensionCommand("tab.get");
      return { ok: true, tab: data, lastSelection };
    }
    if (action === "tab_navigate") {
      const url = String(payload.url || "").trim();
      if (!/^https?:\/\//i.test(url)) return { ok: false, error: "Dozwolone są tylko adresy http/https." };
      const data = await sendExtensionCommand("tab.navigate", { url });
      return { ok: true, data };
    }
    if (action === "detect_browsers") {
      return { ...(await awareness.detectBrowsers()), session: awareness.detectSession() };
    }
    if (action === "tabs_list" || action === "tab_switch" || action === "tab_open" || action === "gemini_status") {
      const connected = Boolean(activePeer && !activePeer.socket.destroyed);
      if (!connected) {
        const det = await awareness.detectBrowsers();
        return awareness.permissionDenied({ browsersRunning: det.result?.browsers?.map((b) => b.id) || [] });
      }
      try {
        const raw = await sendExtensionCommand("tabs.list");
        const tabs = Array.isArray(raw) ? raw.map(awareness.sanitizeTab) : [];
        if (action === "tabs_list") {
          return awareness.envelope({ success: true, status: "SUCCESS", result: { tabs, browser: activePeer?.browser || null }, evidence: { count: tabs.length } });
        }
        if (action === "tab_open") {
          const url = String(payload.url || "").trim();
          if (!/^https?:\/\//i.test(url)) return awareness.envelope({ success: false, status: "FAILED", error: "err:bad-url", evidence: {} });
          const data = await sendExtensionCommand("tab.open", { url });
          const after = await sendExtensionCommand("tabs.list");
          const opened = Array.isArray(after) && after.some((t) => t.tabId === data?.tabId);
          return awareness.envelope({ success: opened, status: opened ? "SUCCESS" : "UNVERIFIED", result: { tabId: data?.tabId ?? null }, error: opened ? null : "err:tab-not-confirmed", evidence: { tabInList: opened } });
        }
        if (action === "tab_switch") {
          const q = String(payload.query || "").toLowerCase().trim();
          const id = payload.tabId != null ? Number(payload.tabId) : null;
          const hit = tabs.find((t) => (id != null ? t.tabId === id : q && (t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q))));
          if (!hit) return awareness.envelope({ success: false, status: "FAILED", error: "err:tab-not-found", evidence: { tabsChecked: tabs.length } });
          await sendExtensionCommand("tab.activate", { tabId: hit.tabId });
          const after = await sendExtensionCommand("tabs.list");
          const act = Array.isArray(after) ? after.find((t) => t.tabId === hit.tabId) : null;
          const ok = Boolean(act && act.active);
          return awareness.envelope({ success: ok, status: ok ? "SUCCESS" : "UNVERIFIED", result: { tabId: hit.tabId, title: hit.title, url: hit.url }, error: ok ? null : "err:tab-switch-unconfirmed", evidence: { activeAfter: ok } });
        }
        // gemini_status
        const gem = tabs.filter((t) => awareness.isGeminiUrl(t.url));
        let domState = null;
        const target = gem.find((t) => t.active) || gem[0];
        if (target) {
          try { domState = await sendExtensionCommand("gemini.state", { tabId: target.tabId }, 8000); } catch { domState = null; }
        }
        return awareness.classifyGemini({ tabs, domState });
      } catch (e) {
        return awareness.envelope({ success: false, status: "FAILED", error: "err:bridge-command-failed", evidence: { message: String(e && e.message ? e.message : e).slice(0, 160) } });
      }
    }
    if (action === "selection") {
      const data = await sendExtensionCommand("page.selection");
      return { ok: true, selection: data };
    }
    if (action === "aether_locate") {
      const data = await sendExtensionCommand("aether.locate", {
        query: String(payload.query || ""),
        ordinalIndex: payload.ordinalIndex ?? null,
        highlight: payload.highlight !== false,
        ttlMs: payload.ttlMs || 5000,
      }, 6000);
      return { ok: true, data };
    }
    if (action === "aether_clear") {
      const data = await sendExtensionCommand("aether.clearHighlight", {}, 4000);
      return { ok: true, data };
    }
    return { ok: false, error: `Nieznana akcja BrowserBridge: ${action}` };
  }

  function close() {
    if (activePeer) {
      activePeer.socket.destroy();
      activePeer = null;
    }
    if (server) {
      try {
        server.close();
      } catch {
        /* ignore */
      }
      server = null;
    }
  }

  return { ensureStarted, command, close };
}

module.exports = { createBrowserBridgeService, isLoopback, parseExtensionOrigin };
