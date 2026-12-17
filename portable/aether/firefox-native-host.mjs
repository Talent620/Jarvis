#!/usr/bin/env node
/**
 * JARVIS AETHER OMNIVERSE — Firefox WebExtensions Native Messaging Host (Etap A4 Level 3).
 *
 * Implementuje standardowy protokół Native Messaging Mozilla Firefox:
 *  - 4-bajtowa długość komunikatu (UInt32LE) + ładunek UTF-8 JSON na stdin/stdout,
 *  - wersjonowany, typowany protokół `{ v: 1, requestId, type, method, params, timeoutMs }`,
 *  - walidacja nadawcy (`allowedExtensionIds`), obsługa timeoutów i anulowania (`type: "cancel"`),
 *  - generator manifestu `~/.mozilla/native-messaging-hosts/jarvis_aether_bridge.json`.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const NATIVE_HOST_NAME = "jarvis_aether_bridge";
export const ALLOWED_EXTENSION_IDS = ["jarvis-bridge@jarvis.local"];
export const MAX_NATIVE_MESSAGE_BYTES = 1024 * 1024;

export function encodeNativeMessage(payload) {
  const jsonBuf = Buffer.from(JSON.stringify(payload), "utf8");
  if (jsonBuf.length > MAX_NATIVE_MESSAGE_BYTES) {
    throw new Error(`Przekroczono limit wiadomości Native Messaging (${jsonBuf.length} > ${MAX_NATIVE_MESSAGE_BYTES}).`);
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(jsonBuf.length, 0);
  return Buffer.concat([header, jsonBuf]);
}

/**
 * Dekoduje bufor strumienia Native Messaging (zwraca listę pełnych obiektów JSON oraz resztę bufora).
 */
export function decodeNativeMessages(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 4 <= buffer.length) {
    const len = buffer.readUInt32LE(offset);
    if (len > MAX_NATIVE_MESSAGE_BYTES) {
      throw new Error(`Niedozwolona długość ramki Native Messaging: ${len}`);
    }
    if (offset + 4 + len > buffer.length) {
      break;
    }
    const slice = buffer.subarray(offset + 4, offset + 4 + len);
    messages.push(JSON.parse(slice.toString("utf8")));
    offset += 4 + len;
  }
  return { messages, rest: buffer.subarray(offset) };
}

export function validateNativeRequest(msg) {
  if (!msg || typeof msg !== "object") {
    return { valid: false, error: "Żądanie musi być obiektem JSON." };
  }
  if (Number(msg.v) !== 1) {
    return { valid: false, error: `Nieobsługiwana wersja protokołu Native Messaging: ${String(msg.v)}` };
  }
  if (!msg.requestId || typeof msg.requestId !== "string") {
    return { valid: false, error: "Brak poprawnego requestId." };
  }
  if (msg.extensionId && !ALLOWED_EXTENSION_IDS.includes(String(msg.extensionId))) {
    return { valid: false, error: `Nieautoryzowany identyfikator rozszerzenia: ${String(msg.extensionId)}` };
  }
  if (msg.type !== "request" && msg.type !== "cancel" && msg.type !== "ping") {
    return { valid: false, error: `Nieobsługiwany typ komunikatu: ${String(msg.type)}` };
  }
  return { valid: true };
}

/**
 * Tworzy kontroler routingu komunikatów Native Messaging z obsługą anulowania i timeoutów.
 */
export function createNativeHostSession({ onDispatch, defaultTimeoutMs = 4500 } = {}) {
  const inflight = new Map();

  async function processMessage(msg) {
    const check = validateNativeRequest(msg);
    if (!check.valid) {
      return { v: 1, requestId: msg?.requestId || null, type: "response", ok: false, error: check.error };
    }
    if (msg.type === "ping") {
      return { v: 1, requestId: msg.requestId, type: "response", ok: true, pong: true, ts: Date.now() };
    }
    if (msg.type === "cancel") {
      const ac = inflight.get(msg.requestId);
      if (ac) {
        ac.abort();
        inflight.delete(msg.requestId);
      }
      return { v: 1, requestId: msg.requestId, type: "response", ok: true, cancelled: Boolean(ac) };
    }

    const ac = new AbortController();
    inflight.set(msg.requestId, ac);
    const timeoutMs = Math.max(200, Math.min(20000, Number(msg.timeoutMs) || defaultTimeoutMs));
    let timer = null;

    try {
      const result = await Promise.race([
        Promise.resolve(onDispatch ? onDispatch(msg.method, msg.params || {}, { signal: ac.signal }) : { echo: true }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timeout Native Messaging (${timeoutMs} ms)`)), timeoutMs);
        }),
      ]);
      if (ac.signal.aborted) {
        return { v: 1, requestId: msg.requestId, type: "response", ok: false, code: "CANCELLED", error: "Żądanie anulowane." };
      }
      return { v: 1, requestId: msg.requestId, type: "response", ok: true, data: result };
    } catch (err) {
      return {
        v: 1,
        requestId: msg.requestId,
        type: "response",
        ok: false,
        error: err?.message || String(err),
      };
    } finally {
      if (timer) clearTimeout(timer);
      inflight.delete(msg.requestId);
    }
  }

  return { processMessage, activeCount: () => inflight.size };
}

/**
 * Generuje i opcjonalnie zapisuje manifest Firefox Native Messaging w `~/.mozilla/native-messaging-hosts/`.
 */
export function buildFirefoxNativeHostManifest({ hostScriptPath }) {
  return {
    name: NATIVE_HOST_NAME,
    description: "JARVIS AETHER Omniverse — Firefox Element Locator & Bridge Host",
    path: path.resolve(hostScriptPath),
    type: "stdio",
    allowed_extensions: ALLOWED_EXTENSION_IDS,
  };
}

export function installFirefoxNativeManifest({
  hostScriptPath = path.resolve(import.meta.dirname || process.cwd(), "firefox-native-host.mjs"),
  targetDir = path.join(os.homedir(), ".mozilla", "native-messaging-hosts"),
} = {}) {
  fs.mkdirSync(targetDir, { recursive: true });
  const manifestPath = path.join(targetDir, `${NATIVE_HOST_NAME}.json`);
  const manifest = buildFirefoxNativeHostManifest({ hostScriptPath });
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 });
  return { ok: true, manifestPath, manifest };
}

function runStdioHost() {
  const session = createNativeHostSession({
    onDispatch: async (method, params) => ({
      bridge: NATIVE_HOST_NAME,
      method,
      params,
      status: "READY",
    }),
  });
  let buf = Buffer.alloc(0);
  process.stdin.on("data", async (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    try {
      const { messages, rest } = decodeNativeMessages(buf);
      buf = rest;
      for (const m of messages) {
        const resp = await session.processMessage(m);
        process.stdout.write(encodeNativeMessage(resp));
      }
    } catch (err) {
      process.stdout.write(
        encodeNativeMessage({
          v: 1,
          requestId: null,
          type: "response",
          ok: false,
          error: err?.message || String(err),
        }),
      );
      buf = Buffer.alloc(0);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runStdioHost();
}
