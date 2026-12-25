#!/usr/bin/env node
/**
 * JARVIS LIVE VOICE ENGINE — Dwukierunkowy serwer WebSocket + REST (127.0.0.1:3230).
 *
 * Architektura real-time (bez przesyłania całych plików WAV po zakończeniu mówienia):
 * - Klient → Serwer (WS /ws/live): ciągłe ramki binarne PCM16 16 kHz + zdarzenia sterujące JSON
 * - Serwer → Klient (WS /ws/live): ramki binarne [turnId:u32 | sampleRate:u32 | PCM16 24 kHz]
 *   oraz zdarzenia JSON (vad_state, asr_final, route_decision, llm_token, llm_sentence,
 *   tts_start, tts_end, barge_in_ack, tool_confirmation_required, memory_saved, metrics).
 * - Bezpieczeństwo: wyłącznie loopback (`127.0.0.1`), ochrona Host/Origin (blokada `Origin: null`),
 *   losowy token 256-bit w `.jarvis-live/runtime/connection.json` (0600), twarda bramka zgody.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket, { WebSocketServer } from "ws";
import { createAsrEngine } from "./asr.mjs";
import { DEFAULT_PROFILES_PATH, loadVoiceProfiles, probeHardwareMetrics, redactSecrets, REPO_ROOT } from "./config.mjs";
import { buildVoiceTurnPrompt, cleanForSpokenPolish, getVoicePersonaSystemPrompt, streamVoiceLlm } from "./llm.mjs";
import { createLiveMemoryStore } from "./memory.mjs";
import { isShortGreetingOrAck, normalizeMode, routeVoiceIntent } from "./router.mjs";
import { createVoiceToolBridge } from "./tools.mjs";
import { createTtsEngine } from "./tts.mjs";
import { StreamingVad } from "./vad.mjs";
import { createDualCortexEngine } from "./dual-cortex/index.mjs";
import { createTriHemisphereTrustDb } from "./tri-hemisphere-sqlite.mjs";

const requireFromHere = createRequire(import.meta.url);
let defaultColabAuto = null;
let defaultKaggleBridge = null;
try {
  defaultColabAuto = requireFromHere("../electron/colab-auto.cjs");
} catch {
  defaultColabAuto = null;
}
try {
  defaultKaggleBridge = requireFromHere("../electron/kaggle-bridge.cjs");
} catch {
  defaultKaggleBridge = null;
}

const VERSION = "1.1.0";
const MAX_BODY_BYTES = 2_000_000;
const MAX_WS_CLIENTS = Math.max(4, Number(process.env.JARVIS_LIVE_MAX_CLIENTS || 16));
const ALLOWED_CLIENTS = new Set(["jarvis-ui", "cli", "electron"]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const CAPACITOR_PROTOCOLS = new Set(["capacitor:", "ionic:", "app:"]);

const BACKCHANNEL_ONLY_RE = /^(?:(?:mhm+|yhym+|yhm+|aha+|ok|okej|jasne|dobra|no|ta|dokładnie|rozumiem)[\s,.!?]*)+$/i;
const RESUME_CUT_THOUGHT_RE = /\b(?:dokończ\s+myśl|dokoncz\s+mysl|wróć\s+do\s+tego\s+co\s+przerwałem|wroc\s+do\s+tego\s+co\s+przerwalem|co\s+jeszcze\s+chciałeś\s+powiedzieć|co\s+chciałeś\s+dodać|dokończ\s+tę\s+opcję|dokończ\s+drugą\s+opcję|mów\s+dalej\s+o\s+tym)\b/i;

function computeCutOffUnheard(fullText, spokenPrefix) {
  const full = String(fullText || "").trim();
  const spoken = String(spokenPrefix || "").trim();
  if (!full) return "";
  if (!spoken) return full;
  if (full.startsWith(spoken)) return full.slice(spoken.length).trim();
  const idx = full.indexOf(spoken);
  if (idx >= 0) return full.slice(idx + spoken.length).trim();
  return "";
}

const VOICE_CONFIRM_YES_RE = /^(?:tak|potwierdzam|potwierd[zź]|akcept(?:uj[eę]?)?|zaakceptuj|zatwierd[zź](?:am)?|zgoda|zgadzam\s+si[eę]|wykonaj|zezw[oó]l|zr[oó]b\s+to|dzia[łl]aj|r[oó]b\s+to|wdr[oó][żz]|pozwalam|puszczaj|jedziemy|le[ćc]\s+z\s+tym|(?:tak|ok|okej|jasne),?\s*(?:potwierdzam|akceptuj[eę]?|wykonaj|usu[ńn]|zgoda|zr[oó]b\s+to|dawaj|dzia[łl]aj|wdr[oó][żz]|pozwalam))[!?. ]*$/i;
const VOICE_CONFIRM_NO_RE = /^(?:nie|anuluj|stop|st[oó]j|odrzucam|odwo[łl]aj|nie\s+usuwaj|nie\s+r[oó]b|nie\s+wykonuj|nie\s+potwierdzam|nie\s+zgadzam\s+si[eę]|jednak\s+nie|cofnij|zostaw\s+to|wstrzymaj|zatrzymaj|rezygnuj[eę]|nie,?\s*(?:anuluj|stop|dzi[eę]kuj[eę]|usuwaj|wykonuj|potwierdzam|zgadzam\s+si[eę]|rezygnuj[eę]|nie\s+potwierdzam)|anuluj\s+to)[!?. ]*$/i;
const VOICE_NEGATION_GUARD_RE = /\b(?:nie\s+(?:potwierdzam|zgadzam|wykonuj|r[oó]b|usuwaj|wdra[żz]aj|chc[eę]|akceptuj[eę]?)|jednak\s+nie|anuluj|odwo[łl]aj|cofnij|stop|st[oó]j|wstrzymaj|odrzucam|rezygnuj[eę])\b/i;

export function classifyLiveVoiceConfirmation(text) {
  const clean = String(text || "").trim();
  if (!clean) return "none";
  const hasYes = VOICE_CONFIRM_YES_RE.test(clean);
  const hasNo = VOICE_CONFIRM_NO_RE.test(clean);
  const hasNegGuard = VOICE_NEGATION_GUARD_RE.test(clean);
  const startsWithYesToken = /^(?:tak|ok|okej|jasne|zgoda|potwierdzam|zatwierdzam|pozwalam|akceptuj[eę]?)\b/i.test(clean);
  if (hasYes && (hasNo || hasNegGuard)) return "unclear";
  if (startsWithYesToken && (hasNo || hasNegGuard)) return "unclear";
  if (hasNegGuard || hasNo) return "no";
  if (hasYes) return "yes";
  return "none";
}

export function parseLiveAutonomyCommand(text) {
  const clean = String(text || "").trim();
  if (!clean) return "none";
  if (/\b(?:w[łl][ąa]cz\s+pe[łl]n[ąa]\s+autonomi[ęe]|daj\s+pe[łl]ne\s+uprawnienia(?:\s+na\s+(?:t[ęe]\s+)?sesj[ęe])?|odblokuj\s+pe[łl]ne\s+uprawnienia|masz\s+pe[łl]n[ąa]\s+zgod[ęe]|tryb\s+pe[łl]nej\s+autonomii|pe[łl]na\s+autonomia\s+na\s+sesj[ęe])\b/i.test(clean)) {
    return "grant_session";
  }
  if (/\b(?:tryb\s+bezpieczny|wy[łl][ąa]cz\s+pe[łl]n[ąa]\s+autonomi[ęe]|cofnij\s+uprawnienia|pytaj\s+przed\s+akcjami|ogranicz\s+uprawnienia)\b/i.test(clean)) {
    return "revoke_session";
  }
  return "none";
}

const STANCE_EXEC_PURE_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:przesta[ńn]\s+(?:dyskutowa[ćc]|gada[ćc]|filozofowa[ćc]|polemizowa[ćc])|koniec\s+(?:dyskusji|gadania|filozofowania)|nie\s+dyskutuj|nie\s+gadaj|bez\s+gadania|bez\s+dyskusji|mniej\s+gadania|tryb\s+(?:wykonania|rozkaz[oó]w|dzia[łl]ania)|tylko\s+dzia[łl]aj|przesta[ńn]\s+pyta[ćc])[!?. ]*$/i;
const STANCE_EXEC_PREFIX_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:przesta[ńn]\s+(?:dyskutowa[ćc]|gada[ćc]|filozofowa[ćc]|polemizowa[ćc])|koniec\s+(?:dyskusji|gadania|filozofowania)|nie\s+dyskutuj|nie\s+t[łl]umacz|nie\s+pytaj|bez\s+(?:gadania|dyskusji)|mniej\s+gadania|po\s+prostu\s+zr[oó]b)(?:[\s,;:-]+(?:tylko|po\s+prostu|i|a|zamiast\s+tego|teraz|od\s+razu|ju[żz])?)+[\s,;:-]+(.+)$/i;
const STANCE_DEBATE_PURE_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:(?:pogadajmy|podyskutujmy|porozmawiajmy)(?:\s+(?:lu[źz]no|na\s+luzie|swobodnie|jak\s+kumple|o\s+[żz]yciu))?|wr[oó][ćc]\s+do\s+(?:rozmowy|dyskusji)|mo[żz]esz\s+dyskutowa[ćc]|zadawaj\s+mi\s+pytania|tryb\s+(?:rozmowy|dyskusji))[!?. ]*$/i;
const STANCE_DEBATE_PREFIX_RE = /^(?:(?:hej|ok|ej|jarvis)[,:\s]+)*(?:pogadajmy|podyskutujmy|porozmawiajmy(?:\s+(?:lu[źz]no|na\s+luzie|swobodnie))?|tryb\s+(?:rozmowy|dyskusji))[\s,;:-]+((?:o|na\s+temat)\s+.+)$/i;

export function parseLiveStanceOverride(text) {
  const clean = String(text || "").trim();
  if (!clean) return { switchedTo: null, strippedCommand: "", pureSwitch: false, ackPl: "" };
  if (STANCE_EXEC_PURE_RE.test(clean)) {
    return { switchedTo: "execute_now", strippedCommand: "", pureSwitch: true, ackPl: "Jasne. Koniec dyskusji — mów co zrobić, a od razu wykonuję." };
  }
  const ep = STANCE_EXEC_PREFIX_RE.exec(clean);
  if (ep && ep[1] && ep[1].trim().length >= 2) {
    return { switchedTo: "execute_now", strippedCommand: ep[1].trim(), pureSwitch: false, ackPl: "Wykonuję od razu." };
  }
  if (STANCE_DEBATE_PURE_RE.test(clean)) {
    return { switchedTo: "companion_debate", strippedCommand: "", pureSwitch: true, ackPl: "Jasne, wracamy do luźnej rozmowy — o czym chcesz pogadać?" };
  }
  const dp = STANCE_DEBATE_PREFIX_RE.exec(clean);
  if (dp && dp[1]) {
    return { switchedTo: "companion_debate", strippedCommand: `Porozmawiajmy swobodnie ${dp[1].trim()}`, pureSwitch: false, ackPl: "" };
  }
  return { switchedTo: null, strippedCommand: "", pureSwitch: false, ackPl: "" };
}

export function parseLiveIncognitoCommand(text) {
  const clean = String(text || "").trim();
  if (!clean) return "none";
  if (/(?:wy[łl][ąa]cz\s+(?:tryb\s+)?incognito|koniec\s+incognito|zapisuj\s+rozmow[ęey]|wr[oó][ćc]\s+do\s+pami[ęe]ci)/i.test(clean)) {
    return "disable";
  }
  if (/(?:w[łl][ąa]cz\s+(?:tryb\s+)?incognito|tryb\s+incognito|rozmowa\s+bez\s+(?:pami[ęe]ci|zapisu)|bez\s+zapisu\s+rozmowy|bez\s+pami[ęe]ci\s+incognito)/i.test(clean)) {
    return "enable";
  }
  return "none";
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function loadOrCreatePersistentBridgeToken(explicitPath) {
  const targetPath = path.resolve(
    explicitPath ||
      process.env.JARVIS_BRIDGE_TOKEN_FILE ||
      path.join(os.homedir(), ".config", "jarvis", "bridge-token.json"),
  );
  try {
    if (fs.existsSync(targetPath)) {
      const parsed = JSON.parse(fs.readFileSync(targetPath, "utf8"));
      if (parsed && typeof parsed.token === "string" && parsed.token.trim().length >= 16) {
        try { fs.chmodSync(targetPath, 0o600); } catch { /* ignore */ }
        return parsed.token.trim();
      }
    }
  } catch {
    /* create fresh token below */
  }
  const fresh = crypto.randomBytes(32).toString("hex");
  try {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      targetPath,
      JSON.stringify({ token: fresh, createdAt: new Date().toISOString() }, null, 2),
      { encoding: "utf8", mode: 0o600 },
    );
    try { fs.chmodSync(targetPath, 0o600); } catch { /* ignore */ }
  } catch {
    /* ignore fs errors in read-only sandboxes */
  }
  return fresh;
}

function stripIpv4Mapped(addr) {
  const ip = String(addr || "").trim();
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

export function isLoopbackAddress(addr) {
  const ip = stripIpv4Mapped(addr);
  return ip === "127.0.0.1" || ip === "::1";
}

export function isTailscaleIpv4(addr) {
  const ip = stripIpv4Mapped(addr);
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  return a === 100 && b >= 64 && b <= 127;
}

/**
 * Sprawdź, czy adres IP należy WYŁĄCZNIE do prywatnej sieci domowej (RFC1918) lub Tailscale (100.64.0.0/10).
 * Publiczne adresy Internetowe są ZAWSZE odrzucane!
 */
export function isPrivateLanIpv4(addr) {
  const ip = stripIpv4Mapped(addr);
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale CGNAT
  return false;
}

export function detectPrivateLanIpv4List() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info && info.family === "IPv4" && !info.internal && isPrivateLanIpv4(info.address)) {
        out.push(info.address);
      }
    }
  }
  return out;
}

export function detectHostNetworkEndpoints(boundPort = 3230) {
  const lanIps = [];
  const tailscaleIps = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (!info || info.family !== "IPv4" || info.internal) continue;
      if (isTailscaleIpv4(info.address)) {
        tailscaleIps.push(info.address);
      } else if (isPrivateLanIpv4(info.address)) {
        lanIps.push(info.address);
      }
    }
  }
  return {
    lanIps,
    tailscaleIps,
    lanUrls: lanIps.map((ip) => `http://${ip}:${boundPort}`),
    tailscaleUrls: tailscaleIps.map((ip) => `http://${ip}:${boundPort}`),
    hostname: os.hostname(),
  };
}

function buildHostMagicLinkServer(netInfo, bridgeToken) {
  const params = new URLSearchParams();
  if (netInfo.lanUrls?.[0]) params.set("lan", netInfo.lanUrls[0]);
  if (netInfo.tailscaleUrls?.[0]) params.set("ts", netInfo.tailscaleUrls[0]);
  if (bridgeToken) params.set("lt", bridgeToken);
  if (netInfo.hostname) params.set("name", netInfo.hostname);
  return `jarvis-live://pair?${params.toString()}`;
}

function isLocalOrigin(origin, allowLan = false) {
  if (!origin) return true;
  if (origin === "null") return false;
  try {
    const u = new URL(origin);
    if (LOOPBACK_HOSTS.has(u.hostname) && (u.protocol === "http:" || u.protocol === "https:" || CAPACITOR_PROTOCOLS.has(u.protocol))) {
      return true;
    }
    if (CAPACITOR_PROTOCOLS.has(u.protocol)) {
      return true;
    }
    if (allowLan && (u.protocol === "http:" || u.protocol === "https:") && isPrivateLanIpv4(u.hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isAllowedHostHeader(hostHeader, allowLan = false) {
  if (!hostHeader) return false;
  const host = String(hostHeader).trim().toLowerCase().replace(/:\d+$/, "");
  if (LOOPBACK_HOSTS.has(host)) return true;
  return allowLan && isPrivateLanIpv4(host);
}

function corsHeaders(req, allowLan = false) {
  const origin = req.headers.origin;
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Live-Token, X-Jarvis-Token, X-Live-Client, Authorization, Access-Control-Request-Private-Network",
    Vary: "Origin",
  };
  if (allowLan || String(req.headers["access-control-request-private-network"] || "").toLowerCase() === "true") {
    headers["Access-Control-Allow-Private-Network"] = "true";
  }
  if (origin && isLocalOrigin(origin, allowLan)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Payload przekracza limit 2 MB."));
        return;
      }
      raw += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch { reject(new Error("Niepoprawny JSON.")); }
    });
    req.on("error", reject);
  });
}

function sendJson(req, res, status, payload, allowLan = false) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...corsHeaders(req, allowLan),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

/**
 * Zapakuj chunk audio PCM16 24 kHz w 8-bajtowy nagłówek [turnId:u32LE | sampleRate:u32LE | PCM16].
 */
export function framePcmAudioPacket(turnId, sampleRate, pcmBuf) {
  const hdr = Buffer.alloc(8);
  hdr.writeUInt32LE(turnId >>> 0, 0);
  hdr.writeUInt32LE(sampleRate >>> 0, 4);
  return Buffer.concat([hdr, pcmBuf]);
}

function parseIpv6Hextets(rawHost) {
  let h = String(rawHost || "").toLowerCase().replace(/^\[|\]$/g, "").split("%")[0].replace(/\.+$/, "");
  if (!h.includes(":")) return null;
  const v4Tail = h.match(/:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Tail) {
    const octets = v4Tail.slice(1).map(Number);
    if (octets.some((n) => n > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    h = h.slice(0, v4Tail.index) + `:${hi}:${lo}`;
    if (h.startsWith(":") && !h.startsWith("::")) h = `:${h}`;
  }
  const halves = h.split("::");
  if (halves.length > 2) return null;
  const parsePart = (part) => {
    if (!part) return [];
    const tokens = part.split(":");
    if (tokens.some((t) => !/^[0-9a-f]{1,4}$/.test(t))) return null;
    return tokens.map((t) => parseInt(t, 16));
  };
  const left = parsePart(halves[0]);
  if (!left) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const right = parsePart(halves[1]);
  if (!right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

function extractEmbeddedIpv4(rawHost) {
  const w = parseIpv6Hextets(rawHost);
  if (!w) return null;
  const to4 = (hi, lo) => `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  const z04 = w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0;
  if (z04 && w[5] === 0xffff) return to4(w[6], w[7]);
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0xffff && w[5] === 0) return to4(w[6], w[7]);
  if (z04 && w[5] === 0 && (w[6] !== 0 || w[7] > 1)) return to4(w[6], w[7]);
  if (w[0] === 0x0064 && w[1] === 0xff9b && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0) return to4(w[6], w[7]);
  return null;
}

function isForbiddenEndpointUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return true;
    if (u.username || u.password) return true;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0].replace(/\.+$/, "");
    const unwrapped = extractEmbeddedIpv4(h) || (h.startsWith("::ffff:") ? h.slice(7) : h);
    const w = parseIpv6Hextets(h);
    const isEc2V6 = Boolean(w && w[0] === 0xfd00 && w[1] === 0x0ec2 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0 && w[6] === 0 && w[7] === 0x0254);
    if (
      unwrapped === "metadata.google.internal" ||
      unwrapped === "metadata.azure.com" ||
      h === "metadata.google.internal" ||
      h === "metadata.azure.com" ||
      unwrapped === "169.254.169.254" ||
      unwrapped.startsWith("169.254.") ||
      unwrapped === "100.100.100.200" ||
      unwrapped === "fd00:ec2::254" ||
      isEc2V6 ||
      Boolean(w && (w[0] & 0xffc0) === 0xfe80)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function percentile(values, q) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = Math.min(sorted.length - 1, Math.max(0, Math.ceil((q / 100) * sorted.length) - 1));
  return Math.round(sorted[pos] * 100) / 100;
}

/**
 * Parsuje 1-linijkowy kod parowania z Google Colab (`jarvis-colab://<host>?token=...&model=...`
 * lub `https://<host>#token=...&model=...`). Odrzuca nieprawidłowe protokoły oraz adresy metadanych/SSRF.
 */
export function parseColabPairingInput(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { ok: false, error: "Pusty kod parowania Colab." };
  const normalized = trimmed
    .replace(/^jarvis-colab-http:\/\//i, "http://")
    .replace(/^jarvis-colab:\/\//i, "https://");
  try {
    const u = new URL(normalized.includes("://") ? normalized : `https://${normalized}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") {
      return { ok: false, error: "Dozwolony jest wyłącznie protokół HTTPS lub HTTP." };
    }
    if (isForbiddenEndpointUrl(u.toString())) {
      return { ok: false, error: "Odrzucono zablokowany adres endpointu (metadane/SSRF)." };
    }
    let token = (u.searchParams.get("token") || "").trim();
    let model = (u.searchParams.get("model") || "").trim();
    if (u.hash) {
      const hp = new URLSearchParams(u.hash.replace(/^#/, ""));
      if (!token) token = (hp.get("token") || "").trim();
      if (!model) model = (hp.get("model") || "").trim();
    }
    const cleanPath = u.pathname.replace(/\/+$/, "").replace(/\/v1(?:\/chat\/completions)?$/i, "");
    const endpoint = `${u.protocol}//${u.host}${cleanPath}`;
    return { ok: true, endpoint, token, model };
  } catch {
    return { ok: false, error: "Niepoprawny adres lub kod parowania Google Colab." };
  }
}

export function createLiveVoiceServer(opts = {}) {
  const allowLan = Boolean(opts.allowLan ?? (process.env.JARVIS_LIVE_ALLOW_LAN === "1" || process.env.JARVIS_LIVE_ALLOW_LAN === "true"));
  const host = opts.host || process.env.JARVIS_LIVE_HOST || (allowLan ? "0.0.0.0" : "127.0.0.1");
  const port = Number(opts.port ?? process.env.JARVIS_LIVE_PORT ?? 3230);
  const repoRoot = path.resolve(opts.repoRoot || process.env.JARVIS_LIVE_REPO_ROOT || REPO_ROOT);
  const profilesPath = opts.profilesPath || process.env.JARVIS_LIVE_PROFILES_PATH || DEFAULT_PROFILES_PATH;
  const runtimeDir = path.resolve(opts.runtimeDir || process.env.JARVIS_LIVE_RUNTIME_DIR || path.join(repoRoot, ".jarvis-live", "runtime"));
  const dbPath = path.resolve(opts.dbPath || process.env.JARVIS_LIVE_DB_PATH || path.join(repoRoot, ".jarvis-live", "memory.sqlite"));
  const usePersistentBridgeFile =
    !opts.token &&
    !process.env.JARVIS_LIVE_TOKEN &&
    (Boolean(opts.bridgeTokenPath) || (!opts.runtimeDir && !process.env.JARVIS_LIVE_RUNTIME_DIR));
  const token =
    opts.token ||
    process.env.JARVIS_LIVE_TOKEN ||
    (usePersistentBridgeFile
      ? loadOrCreatePersistentBridgeToken(opts.bridgeTokenPath)
      : crypto.randomBytes(32).toString("hex"));
  const wsTickets = new Map();
  const ollamaUrl = opts.ollamaUrl || process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
  const defaultUnrestricted = Boolean(
    opts.unrestrictedAutonomy ?? /^(1|true|yes|on)$/i.test(String(process.env.JARVIS_UNRESTRICTED_AUTONOMY || "")),
  );

  let profilesConfig = loadVoiceProfiles(profilesPath);
  const colabCliBridge = opts.colabCliBridge || defaultColabAuto;
  const kaggleCliBridge = opts.kaggleCliBridge || defaultKaggleBridge;

  // Stan aktywnego interaktywnego GPU Google Colab — wyłącznie w pamięci RAM (nigdy na dysku / w Git!)
  let colabRuntime = {
    connected: false,
    endpoint: "",
    model: "",
    gpu: "",
    vramGb: null,
    cuSpent: null,
    cuMeasurement: "unknown",
    cuLimit: null,
    cuRatePerHour: null,
    voiceTts: false,
    voiceAsr: false,
    ttsVoice: "pl-PL-MarekNeural",
    connectedAt: null,
    apiKey: "",
  };

  // Stan aktywnego Modal Brain + Modal Voice (serverless GPU full-duplex z 6 grudnia 2026) — wyłącznie w RAM!
  let modalRuntime = {
    connected: false,
    brainEndpoint: "",
    voiceEndpoint: "",
    model: "",
    gpu: "",
    voiceTts: false,
    voiceAsr: false,
    ttsVoice: "pl-PL-MarekNeural",
    connectedAt: null,
    latencyMs: null,
    apiKey: "",
  };

  function publicColabState() {
    return {
      connected: colabRuntime.connected,
      endpoint: colabRuntime.endpoint,
      model: colabRuntime.model,
      gpu: colabRuntime.gpu,
      vramGb: colabRuntime.vramGb,
      cuSpent: colabRuntime.cuSpent,
      cuMeasurement: colabRuntime.cuMeasurement,
      cuLimit: colabRuntime.cuLimit,
      cuRatePerHour: colabRuntime.cuRatePerHour,
      voiceTts: colabRuntime.voiceTts,
      voiceAsr: colabRuntime.voiceAsr,
      ttsVoice: colabRuntime.ttsVoice,
      connectedAt: colabRuntime.connectedAt,
      hasToken: Boolean(colabRuntime.apiKey),
    };
  }

  function publicModalState() {
    return {
      connected: modalRuntime.connected,
      brainEndpoint: modalRuntime.brainEndpoint,
      voiceEndpoint: modalRuntime.voiceEndpoint,
      model: modalRuntime.model,
      gpu: modalRuntime.gpu,
      voiceTts: modalRuntime.voiceTts,
      voiceAsr: modalRuntime.voiceAsr,
      ttsVoice: modalRuntime.ttsVoice,
      connectedAt: modalRuntime.connectedAt,
      latencyMs: modalRuntime.latencyMs,
      hasToken: Boolean(modalRuntime.apiKey),
    };
  }

  function resolveActiveRemoteVoice() {
    if (modalRuntime.connected && modalRuntime.voiceEndpoint) {
      return {
        remoteAsrUrl: modalRuntime.voiceAsr ? modalRuntime.voiceEndpoint : "",
        remoteAsrToken: modalRuntime.apiKey,
        remoteEndpoint: modalRuntime.voiceTts ? modalRuntime.voiceEndpoint : "",
        remoteToken: modalRuntime.apiKey,
        remoteProtocol: "modal",
        voice: modalRuntime.ttsVoice,
      };
    }
    if (colabRuntime.connected && colabRuntime.endpoint) {
      return {
        remoteAsrUrl: colabRuntime.voiceAsr ? colabRuntime.endpoint : "",
        remoteAsrToken: colabRuntime.apiKey,
        remoteEndpoint: colabRuntime.voiceTts ? colabRuntime.endpoint : "",
        remoteToken: colabRuntime.apiKey,
        remoteProtocol: "colab",
        voice: colabRuntime.ttsVoice,
      };
    }
    return null;
  }

  function sanitizeManualOverride(ov) {
    if (!ov) return null;
    const { apiKey: _redacted, ...rest } = ov;
    return { ...rest, hasApiKey: Boolean(_redacted) };
  }

  function sanitizeProfilesConfig(cfg) {
    return {
      ...cfg,
      manual_model_override: sanitizeManualOverride(cfg?.manual_model_override),
    };
  }

  async function probeColabHealthServer(endpoint, apiKey) {
    if (typeof opts.colabHealthProbe === "function") {
      return opts.colabHealthProbe({ endpoint, apiKey });
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(`${endpoint.replace(/\/+$/, "")}/health`, {
        headers: {
          authorization: `Bearer ${apiKey}`,
          "x-colab-token": apiKey,
        },
        redirect: "manual",
        signal: ctrl.signal,
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        return { ok: false, error: `Colab HTTP ${res.status}: ${txt.slice(0, 120)}` };
      }
      const data = await res.json().catch(() => null);
      if (!data?.ok) return { ok: false, error: "Serwer Colab nie zwrócił ok=true." };
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function probeModalRuntime({ brainEndpoint, voiceEndpoint, apiKey }) {
    if (typeof opts.modalHealthProbe === "function") {
      return opts.modalHealthProbe({ brainEndpoint, voiceEndpoint, apiKey });
    }
    const cleanBrain = String(brainEndpoint || "").trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
    const cleanVoice = String(voiceEndpoint || "").trim().replace(/\/+$/, "").replace(/\/v1\/(?:stt|tts|duplex)$/i, "");
    let detectedModel = "";
    let detectedGpu = "";
    let brainOk = false;
    let voiceOk = false;
    const t0 = performance.now();

    if (cleanBrain) {
      const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
      for (const pathTry of ["/health", "/v1/models"]) {
        try {
          const r = await fetch(`${cleanBrain}${pathTry}`, {
            headers,
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
          });
          if (r.ok) {
            brainOk = true;
            const d = await r.json().catch(() => null);
            if (d?.model) detectedModel = String(d.model);
            else if (Array.isArray(d?.data) && d.data[0]?.id) detectedModel = String(d.data[0].id);
            if (d?.gpu) detectedGpu = String(d.gpu);
            break;
          }
        } catch {
          /* spróbuj kolejny endpoint */
        }
      }
      if (!brainOk) {
        return { ok: false, error: `Modal Brain nie odpowiada pod ${cleanBrain} (/health ani /v1/models).` };
      }
    }

    if (cleanVoice) {
      try {
        const rv = await fetch(`${cleanVoice}/health`, {
          headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
          redirect: "manual",
          signal: AbortSignal.timeout(4000),
        });
        voiceOk = rv.ok;
      } catch {
        voiceOk = false;
      }
    }

    return {
      ok: Boolean(brainOk || voiceOk),
      latencyMs: Math.round(performance.now() - t0),
      model: detectedModel,
      gpu: detectedGpu,
      voiceAsr: voiceOk,
      voiceTts: voiceOk,
    };
  }

  const memoryStore = createLiveMemoryStore({ dbPath, chromaUrl: opts.chromaUrl || process.env.CHROMA_URL });
  const trustDb = createTriHemisphereTrustDb(
    opts.trustDbPath || path.join(path.dirname(dbPath || path.join(repoRoot, ".jarvis-live", "memory.sqlite")), "jarvis_neg_knowledge.sqlite"),
  );
  const asrEngine = createAsrEngine(profilesConfig.asr, { customTranscribe: opts.customTranscribe });
  const ttsEngine = createTtsEngine(profilesConfig.tts, { customSynthesize: opts.customSynthesize });
  let kingMemoryVault = null;
  try {
    const { createKingMemoryVault } = requireFromHere("../electron/king-memory-vault.cjs");
    kingMemoryVault = createKingMemoryVault();
  } catch {
    kingMemoryVault = null;
  }
  const toolBridge = createVoiceToolBridge({
    repoRoot,
    memoryStore,
    forgeUrl: opts.forgeUrl || "http://127.0.0.1:3220",
    kingMemoryVault,
  });
  const dualCortex = createDualCortexEngine({
    repoRoot,
    toolBridge,
    basePort: port || 3230,
    ubuntuDeps: opts.ubuntuDeps,
    androidDeps: opts.androidDeps,
  });

  let lastMetrics = {
    vadMs: 0,
    asrMs: 0,
    ttftMs: 0,
    ttsFirstChunkMs: 0,
    totalFirstAudioMs: 0,
    bargeInStopMs: null,
    activeMode: profilesConfig.active_mode || "auto",
    activeModel: profilesConfig.profiles?.FAST?.model || "qwen3:4b-instruct-2507-q4_K_M",
    activeProvider: profilesConfig.profiles?.FAST?.provider || "ollama",
    fellBack: false,
  };

  const metricsHistory = [];
  const recordTurnMetrics = (entry) => {
    metricsHistory.push({ at: Date.now(), ...entry });
    if (metricsHistory.length > 100) metricsHistory.shift();
  };
  const computeMetricsSummary = () => ({
    count: metricsHistory.length,
    ttftP50Ms: percentile(metricsHistory.map((m) => m.ttftMs), 50),
    ttftP95Ms: percentile(metricsHistory.map((m) => m.ttftMs), 95),
    ttfaP50Ms: percentile(metricsHistory.map((m) => m.totalFirstAudioMs), 50),
    ttfaP95Ms: percentile(metricsHistory.map((m) => m.totalFirstAudioMs), 95),
    totalTurnP50Ms: percentile(metricsHistory.map((m) => m.totalTurnMs), 50),
    totalTurnP95Ms: percentile(metricsHistory.map((m) => m.totalTurnMs), 95),
  });

  function getRemoteAddr(req) {
    return typeof opts.resolveRemoteAddress === "function"
      ? opts.resolveRemoteAddress(req)
      : req.socket?.remoteAddress;
  }

  function extractReqToken(req, urlObj) {
    const xLive = String(req.headers["x-live-token"] || "").trim();
    if (xLive) return xLive;
    const xJarvis = String(req.headers["x-jarvis-token"] || "").trim();
    if (xJarvis) return xJarvis;
    const authHdr = String(req.headers.authorization || "").trim();
    if (authHdr.toLowerCase().startsWith("bearer ")) return authHdr.slice(7).trim();
    if (urlObj) {
      const qTok = String(urlObj.searchParams.get("token") || "").trim();
      if (qTok) return qTok;
      const ticket = String(urlObj.searchParams.get("ticket") || "").trim();
      if (ticket) return ticket;
    }
    return "";
  }

  function pruneExpiredWsTickets(now = Date.now()) {
    for (const [k, v] of wsTickets.entries()) {
      if (!v || v.expiresAt <= now) wsTickets.delete(k);
    }
  }

  function isValidTokenOrTicket(candidate, { consumeTicket = false } = {}) {
    const clean = String(candidate || "").trim();
    if (!clean) return false;
    if (safeEqual(clean, token)) return true;
    const now = Date.now();
    const entry = wsTickets.get(clean);
    if (entry && entry.expiresAt > now) {
      if (consumeTicket) wsTickets.delete(clean);
      return true;
    }
    if (entry) wsTickets.delete(clean);
    if (wsTickets.size > 32) pruneExpiredWsTickets(now);
    return false;
  }

  function isAllowedRemoteIp(addr) {
    if (isLoopbackAddress(addr)) return true;
    return allowLan && isPrivateLanIpv4(addr);
  }

  // Automatyczne pobranie tokenu (/api/session) oraz /api/lan-pair są ZAWSZE ograniczone WYŁĄCZNIE do loopbacka (PC).
  // Telefon Android (APK) w sieci LAN/Tailscale MUSI podać jawny 256-bitowy token z parowania!
  function isTrustedSessionRequest(req) {
    if (!isLoopbackAddress(getRemoteAddr(req))) return false;
    if (!isAllowedHostHeader(req.headers.host, false)) return false;
    if (req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"] || req.headers.forwarded) return false;
    const client = String(req.headers["x-live-client"] || "").trim().toLowerCase();
    if (!ALLOWED_CLIENTS.has(client)) return false;
    if (!isLocalOrigin(req.headers.origin, false)) return false;
    return true;
  }

  function isAuthorizedReq(req, urlObj) {
    if (!isAllowedRemoteIp(getRemoteAddr(req))) return false;
    if (!isAllowedHostHeader(req.headers.host, allowLan)) return false;
    if (!isLocalOrigin(req.headers.origin, allowLan)) return false;
    const candidate = extractReqToken(req, urlObj);
    return isValidTokenOrTicket(candidate, { consumeTicket: false });
  }

  const replyJson = (req, res, status, payload) => sendJson(req, res, status, payload, allowLan);

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || "/", `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port || 3230}`);
    const pathname = urlObj.pathname;

    if (req.method === "OPTIONS") {
      if (!isLocalOrigin(req.headers.origin, allowLan)) {
        return replyJson(req, res, 403, { ok: false, error: "Forbidden origin" });
      }
      res.writeHead(204, corsHeaders(req, allowLan));
      res.end();
      return;
    }

    if (req.method === "GET" && pathname === "/api/health") {
      if (!isAllowedRemoteIp(getRemoteAddr(req)) || !isAllowedHostHeader(req.headers.host, allowLan)) {
        return replyJson(req, res, 403, { ok: false, error: allowLan ? "Private LAN/loopback only" : "Loopback only" });
      }
      const bound = server.address();
      const boundPort = typeof bound === "object" && bound ? bound.port : (port || 3230);
      const netInfo = detectHostNetworkEndpoints(boundPort);
      return replyJson(req, res, 200, {
        ok: true,
        name: "JARVIS Live Voice",
        version: VERSION,
        hostname: os.hostname(),
        allowLan,
        activeMode: profilesConfig.active_mode || "auto",
        profilesSource: profilesConfig.source || "local_default",
        network: {
          allowLan,
          lanUrls: allowLan ? netInfo.lanUrls : [],
          tailscaleUrls: allowLan ? netInfo.tailscaleUrls : [],
        },
        colab: publicColabState(),
        modal: publicModalState(),
        hardware: probeHardwareMetrics(),
        memory: memoryStore.stats(),
        asr: asrEngine.capabilities,
        tts: ttsEngine.capabilities,
        lastMetrics,
        metricsSummary: computeMetricsSummary(),
      });
    }

    if (req.method === "GET" && pathname === "/api/session") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny (X-Live-Client + loopback)." });
      }
      return replyJson(req, res, 200, {
        ok: true,
        token,
        wsPath: "/ws/live",
        geminiRelayPath: "/ws/gemini-live",
        version: VERSION,
      });
    }

    if (req.method === "GET" && pathname === "/api/gemini-live/models") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny (X-Live-Client + loopback)." });
      }
      const gKey = String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || "")
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith("__jarvis_main_vault__:"))[0] || "";
      if (!gKey) {
        return replyJson(req, res, 404, { ok: false, error: "Brak skonfigurowanego klucza GEMINI_API_KEY w sejfie lokalnym." });
      }
      try {
        const up = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
          headers: { "x-goog-api-key": gKey },
          signal: AbortSignal.timeout(8000),
        });
        const data = await up.json().catch(() => ({}));
        return replyJson(req, res, up.status, data);
      } catch (err) {
        return replyJson(req, res, 502, { ok: false, error: redactSecrets(err instanceof Error ? err.message : String(err)) });
      }
    }

    if (pathname === "/api/custom-tools" && req.method === "GET") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny." });
      }
      return replyJson(req, res, 200, { ok: true, tools: toolBridge.customToolsStore.list() });
    }

    if (pathname === "/api/custom-tools" && req.method === "POST") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny." });
      }
      const body = await readJsonBody(req);
      const saved = await toolBridge.customToolsStore.upsert(body || {});
      return replyJson(req, res, saved.ok ? 200 : 400, saved);
    }

    if (pathname === "/api/custom-tools/run" && req.method === "POST") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny." });
      }
      const body = await readJsonBody(req);
      const runRes = await toolBridge.customToolsStore.run(body?.toolName || body?.id || "", body?.input || {});
      return replyJson(req, res, runRes.ok ? 200 : 400, runRes);
    }

    if (pathname.startsWith("/api/custom-tools/") && req.method === "DELETE") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny." });
      }
      const targetId = decodeURIComponent(pathname.slice("/api/custom-tools/".length));
      const delRes = toolBridge.customToolsStore.remove(targetId);
      return replyJson(req, res, delRes.ok ? 200 : 404, delRes);
    }

    if (req.method === "GET" && pathname === "/api/lan-pair") {
      if (!isTrustedSessionRequest(req)) {
        return replyJson(req, res, 403, { ok: false, error: "Wymagany zaufany klient lokalny (X-Live-Client + loopback)." });
      }
      const bound = server.address();
      const boundPort = typeof bound === "object" && bound ? bound.port : (port || 3230);
      const netInfo = detectHostNetworkEndpoints(boundPort);
      return replyJson(req, res, 200, {
        ok: true,
        allowLan,
        port: boundPort,
        token,
        hostname: os.hostname(),
        lanIps: netInfo.lanIps,
        lanUrls: netInfo.lanUrls,
        tailscaleIps: netInfo.tailscaleIps,
        tailscaleUrls: netInfo.tailscaleUrls,
        magicLink: buildHostMagicLinkServer(netInfo, token),
        services: {
          livePort: boundPort,
          ollamaPort: 11434,
          forgePort: 3220,
          siteosPort: 3210,
        },
        colab: publicColabState(),
        modal: publicModalState(),
      });
    }

    if (!isAllowedRemoteIp(getRemoteAddr(req)) || !isAllowedHostHeader(req.headers.host, allowLan) || !isLocalOrigin(req.headers.origin, allowLan)) {
      return replyJson(req, res, 403, { ok: false, error: allowLan ? "Private LAN/loopback only" : "Loopback only" });
    }

    if (!isAuthorizedReq(req, urlObj)) {
      return replyJson(req, res, 401, { ok: false, error: "Brak autoryzacji JARVIS Live (wymagany Bearer / X-Jarvis-Token / X-Live-Token)." });
    }

    if (req.method === "GET" && pathname === "/api/bridge/pair-info") {
      const bound = server.address();
      const boundPort = typeof bound === "object" && bound ? bound.port : (port || 3230);
      const netInfo = detectHostNetworkEndpoints(boundPort);
      return replyJson(req, res, 200, {
        ok: true,
        allowLan,
        port: boundPort,
        hostname: os.hostname(),
        lanIps: netInfo.lanIps,
        lanUrls: netInfo.lanUrls,
        tailscaleIps: netInfo.tailscaleIps,
        tailscaleUrls: netInfo.tailscaleUrls,
        magicLink: buildHostMagicLinkServer(netInfo, token),
      });
    }

    if (req.method === "POST" && pathname === "/api/ws-ticket") {
      const now = Date.now();
      pruneExpiredWsTickets(now);
      const ticket = `jtk_${crypto.randomBytes(24).toString("hex")}`;
      const expiresAt = now + 60_000;
      wsTickets.set(ticket, { expiresAt });
      return replyJson(req, res, 200, {
        ok: true,
        ticket,
        expiresAt,
      });
    }

    try {
      if (req.method === "GET" && pathname === "/api/profiles") {
        const prevOverride = profilesConfig.manual_model_override;
        profilesConfig = loadVoiceProfiles(profilesPath);
        if ((colabRuntime.connected || modalRuntime.connected) && prevOverride) {
          profilesConfig.manual_model_override = prevOverride;
        }
        return replyJson(req, res, 200, {
          ok: true,
          config: sanitizeProfilesConfig(profilesConfig),
          colab: publicColabState(),
          modal: publicModalState(),
        });
      }

      if (req.method === "POST" && pathname === "/api/profiles/mode") {
        const body = await readJsonBody(req);
        if (body.mode) {
          profilesConfig.active_mode = normalizeMode(body.mode).toLowerCase();
        }
        if ("manualModel" in body) {
          if (body.manualModel && body.manualEndpoint && isForbiddenEndpointUrl(body.manualEndpoint)) {
            return replyJson(req, res, 400, { ok: false, error: "Odrzucono zablokowany adres endpointu modelu." });
          }
          profilesConfig.manual_model_override = body.manualModel
            ? {
                model: String(body.manualModel).trim(),
                provider: String(body.manualProvider || "ollama").trim(),
                endpoint: String(body.manualEndpoint || ollamaUrl).trim(),
                ...(body.manualApiKey ? { apiKey: String(body.manualApiKey).trim() } : {}),
              }
            : null;
        }
        return replyJson(req, res, 200, {
          ok: true,
          activeMode: profilesConfig.active_mode,
          manualModelOverride: sanitizeManualOverride(profilesConfig.manual_model_override),
        });
      }

      if (req.method === "GET" && pathname === "/api/colab/status") {
        return replyJson(req, res, 200, { ok: true, colab: publicColabState() });
      }

      if (req.method === "GET" && pathname === "/api/colab/pairing") {
        if (!colabRuntime.connected || !colabRuntime.endpoint || !colabRuntime.apiKey) {
          return replyJson(req, res, 200, { ok: true, connected: false, pairing: "", colab: publicColabState() });
        }
        const scheme = colabRuntime.endpoint.startsWith("http://") ? "jarvis-colab-http://" : "jarvis-colab://";
        const hostPart = colabRuntime.endpoint.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        const params = new URLSearchParams({ token: colabRuntime.apiKey });
        if (colabRuntime.model) params.set("model", colabRuntime.model);
        return replyJson(req, res, 200, {
          ok: true,
          connected: true,
          pairing: `${scheme}${hostPart}?${params.toString()}`,
          colab: publicColabState(),
        });
      }

      if (req.method === "POST" && pathname === "/api/colab/connect") {
        const body = await readJsonBody(req);
        let endpoint = "";
        let apiKey = "";
        let model = "";

        if (body.pairing) {
          const parsed = parseColabPairingInput(body.pairing);
          if (!parsed.ok) return replyJson(req, res, 400, { ok: false, error: parsed.error });
          endpoint = parsed.endpoint;
          apiKey = parsed.token;
          model = parsed.model;
        }
        if (body.url || body.endpoint) {
          const parsed = parseColabPairingInput(body.url || body.endpoint);
          if (!parsed.ok) return replyJson(req, res, 400, { ok: false, error: parsed.error });
          endpoint = parsed.endpoint;
          if (parsed.token && !apiKey) apiKey = parsed.token;
          if (parsed.model && !model) model = parsed.model;
        }
        if (body.token) apiKey = String(body.token).trim();
        if (body.model) model = String(body.model).trim();

        if (!endpoint || !apiKey) {
          return replyJson(req, res, 400, { ok: false, error: "Wymagany jest kod parowania jarvis-colab:// (adres i token sesji)." });
        }

        const probe = await probeColabHealthServer(endpoint, apiKey);
        if (!probe.ok) {
          return replyJson(req, res, 502, {
            ok: false,
            error: redactSecrets(`Nie udało się połączyć z Google Colab GPU: ${probe.error || "brak odpowiedzi"}`),
          });
        }

        const resolvedModel = String(probe.data?.model || model || "colab-gpu-model").trim();
        const isUncensoredModelName = (m) => /dolphin|cydonia|euryale|abliterated|uncensored|venice|lumimaid/i.test(String(m || ""));
        colabRuntime = {
          connected: true,
          endpoint,
          model: resolvedModel,
          gpu: String(probe.data?.gpu || "Google Colab GPU"),
          vramGb: typeof probe.data?.vram_gb === "number" ? probe.data.vram_gb : null,
          cuSpent: typeof probe.data?.cu_spent_estimated === "number" ? probe.data.cu_spent_estimated
            : probe.data?.cu_measurement == null && typeof probe.data?.cu_spent === "number" ? probe.data.cu_spent : null,
          cuMeasurement: typeof probe.data?.cu_spent_estimated === "number" || (probe.data?.cu_measurement == null && typeof probe.data?.cu_spent === "number") ? "estimated" : "unknown",
          cuLimit: typeof probe.data?.cu_limit === "number" ? probe.data.cu_limit : null,
          cuRatePerHour: typeof probe.data?.cu_rate_per_hour_estimated === "number" ? probe.data.cu_rate_per_hour_estimated : null,
          voiceTts: probe.data?.voice_tts === true,
          voiceAsr: probe.data?.voice_asr === true,
          ttsVoice: String(probe.data?.tts_voice || "pl-PL-MarekNeural").trim() || "pl-PL-MarekNeural",
          connectedAt: new Date().toISOString(),
          apiKey,
        };
        profilesConfig.manual_model_override = {
          provider: "openai_compatible",
          endpoint,
          model: resolvedModel,
          apiKey,
          unfiltered: probe.data?.uncensored === true || isUncensoredModelName(resolvedModel),
          timeout_ms: 35_000,
        };
        lastMetrics.activeModel = resolvedModel;
        lastMetrics.activeProvider = "openai_compatible";

        return replyJson(req, res, 200, {
          ok: true,
          colab: publicColabState(),
        });
      }

      if (req.method === "POST" && pathname === "/api/colab/disconnect") {
        colabRuntime = {
          connected: false,
          endpoint: "",
          model: "",
          gpu: "",
          vramGb: null,
          cuSpent: null,
          cuMeasurement: "unknown",
          cuLimit: null,
          cuRatePerHour: null,
          voiceTts: false,
          voiceAsr: false,
          ttsVoice: "pl-PL-MarekNeural",
          connectedAt: null,
          apiKey: "",
        };
        profilesConfig.manual_model_override = null;
        lastMetrics.activeModel = profilesConfig.profiles?.FAST?.model || "qwen3:4b-instruct-2507-q4_K_M";
        lastMetrics.activeProvider = profilesConfig.profiles?.FAST?.provider || "ollama";
        return replyJson(req, res, 200, { ok: true, colab: publicColabState() });
      }

      if (req.method === "GET" && pathname === "/api/colab/catalog") {
        if (!colabRuntime.connected || !colabRuntime.endpoint || !colabRuntime.apiKey) {
          return replyJson(req, res, 409, { ok: false, error: "Google Colab GPU nie jest obecnie podłączony." });
        }
        try {
          const r = await fetch(`${colabRuntime.endpoint}/api/catalog`, {
            headers: {
              Authorization: `Bearer ${colabRuntime.apiKey}`,
              "X-Colab-Token": colabRuntime.apiKey,
            },
            signal: AbortSignal.timeout(5000),
          });
          const data = await r.json().catch(() => null);
          if (!r.ok || !data) {
            return replyJson(req, res, r.status === 404 ? 404 : 502, {
              ok: false,
              error: data?.detail || data?.error || `HTTP ${r.status}`,
            });
          }
          return replyJson(req, res, 200, { ok: true, ...data, colab: publicColabState() });
        } catch (err) {
          return replyJson(req, res, 502, {
            ok: false,
            error: redactSecrets(`Błąd pobierania katalogu Colab: ${err?.message || "timeout"}`),
          });
        }
      }

      if (req.method === "POST" && pathname === "/api/colab/switch-model") {
        if (!colabRuntime.connected || !colabRuntime.endpoint || !colabRuntime.apiKey) {
          return replyJson(req, res, 409, { ok: false, error: "Google Colab GPU nie jest obecnie podłączony." });
        }
        const body = await readJsonBody(req);
        const target = String(body.model_id || body.modelId || body.model || "").trim();
        if (!target) {
          return replyJson(req, res, 400, { ok: false, error: "Podaj model_id do załadowania na Colab GPU." });
        }
        try {
          const r = await fetch(`${colabRuntime.endpoint}/api/switch-model`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${colabRuntime.apiKey}`,
              "X-Colab-Token": colabRuntime.apiKey,
            },
            body: JSON.stringify({ model_id: target }),
            signal: AbortSignal.timeout(150_000),
          });
          const data = await r.json().catch(() => null);
          if (!r.ok || !data?.ok) {
            return replyJson(req, res, r.status === 404 ? 404 : 502, {
              ok: false,
              error: redactSecrets(data?.detail || data?.error || `HTTP ${r.status}`),
            });
          }
          const resolvedModel = String(data.model || target).trim();
          const isUncensoredModelName = (m) => /dolphin|cydonia|euryale|abliterated|uncensored|venice|lumimaid/i.test(String(m || ""));
          colabRuntime.model = resolvedModel;
          if (profilesConfig.manual_model_override) {
            profilesConfig.manual_model_override.model = resolvedModel;
            profilesConfig.manual_model_override.unfiltered = isUncensoredModelName(resolvedModel);
            profilesConfig.manual_model_override.timeout_ms = 35_000;
          }
          lastMetrics.activeModel = resolvedModel;
          return replyJson(req, res, 200, {
            ok: true,
            model: resolvedModel,
            loadSec: data.load_sec ?? null,
            colab: publicColabState(),
          });
        } catch (err) {
          return replyJson(req, res, 502, {
            ok: false,
            error: redactSecrets(`Błąd przełączania modelu na Colab GPU: ${err?.message || "timeout"}`),
          });
        }
      }

      const requireBridgeOrchestrationAccess = () => {
        const remoteAddr = getRemoteAddr(req);
        if (isLoopbackAddress(remoteAddr)) return true;
        if (allowLan && isPrivateLanIpv4(remoteAddr) && isValidTokenOrTicket(extractReqToken(req, urlObj))) {
          return true;
        }
        replyJson(req, res, 403, {
          ok: false,
          error: "Endpointy CLI (Colab/Kaggle) są ograniczone wyłącznie do hosta loopback (127.0.0.1) lub sparowanego LAN/Tailscale z --lan.",
        });
        return false;
      };

      if (req.method === "GET" && pathname === "/api/colab/cli-status") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!colabCliBridge?.colabCliStatus) {
          return replyJson(req, res, 501, { ok: false, installed: false, error: "Brak mostka colab-auto.cjs." });
        }
        const st = await colabCliBridge.colabCliStatus();
        return replyJson(req, res, 200, st);
      }

      if (req.method === "GET" && pathname === "/api/colab/cli-usage") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!colabCliBridge?.colabCliUsage) {
          return replyJson(req, res, 501, { ok: false, installed: false, error: "Brak mostka colab-auto.cjs." });
        }
        const snap = await colabCliBridge.colabCliUsage();
        return replyJson(req, res, 200, snap);
      }

      if (req.method === "GET" && pathname === "/api/colab/cli-sessions") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!colabCliBridge?.colabCliListSessions) {
          return replyJson(req, res, 501, { ok: false, sessions: [], error: "Brak mostka colab-auto.cjs." });
        }
        const sess = await colabCliBridge.colabCliListSessions();
        return replyJson(req, res, 200, sess);
      }

      if (req.method === "POST" && pathname === "/api/colab/cli-start") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!colabCliBridge?.colabCliStart) {
          return replyJson(req, res, 501, { ok: false, error: "Brak mostka colab-auto.cjs." });
        }
        const body = await readJsonBody(req);
        const resStart = await colabCliBridge.colabCliStart(body || {});
        return replyJson(req, res, resStart?.ok ? 200 : 502, resStart);
      }

      if (req.method === "POST" && pathname === "/api/colab/cli-stop") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!colabCliBridge?.colabCliStop) {
          return replyJson(req, res, 501, { ok: false, error: "Brak mostka colab-auto.cjs." });
        }
        const body = await readJsonBody(req);
        const resStop = await colabCliBridge.colabCliStop(body?.sessionName ? String(body.sessionName) : undefined);
        return replyJson(req, res, resStop?.ok ? 200 : 502, resStop);
      }

      if (req.method === "GET" && pathname === "/api/kaggle/status") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!kaggleCliBridge?.kaggleStatus) {
          return replyJson(req, res, 501, { ok: false, installed: false, error: "Brak mostka kaggle-bridge.cjs." });
        }
        const st = await kaggleCliBridge.kaggleStatus();
        return replyJson(req, res, 200, st);
      }

      if (req.method === "POST" && pathname === "/api/kaggle/jobs") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!kaggleCliBridge?.kagglePushJob) {
          return replyJson(req, res, 501, { ok: false, error: "Brak mostka kaggle-bridge.cjs." });
        }
        const body = await readJsonBody(req);
        const resPush = await kaggleCliBridge.kagglePushJob(body);
        return replyJson(req, res, resPush?.ok ? 200 : 400, resPush);
      }

      if (req.method === "GET" && pathname === "/api/kaggle/jobs/status") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!kaggleCliBridge?.kaggleGetJobStatus) {
          return replyJson(req, res, 501, { ok: false, status: "unknown", error: "Brak mostka kaggle-bridge.cjs." });
        }
        const slug = String(urlObj.searchParams.get("slug") || "").trim();
        const st = await kaggleCliBridge.kaggleGetJobStatus(slug);
        return replyJson(req, res, st?.ok ? 200 : 400, st);
      }

      if (req.method === "POST" && pathname === "/api/kaggle/jobs/output") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!kaggleCliBridge?.kaggleDownloadOutput) {
          return replyJson(req, res, 501, { ok: false, files: [], error: "Brak mostka kaggle-bridge.cjs." });
        }
        const body = await readJsonBody(req);
        const dl = await kaggleCliBridge.kaggleDownloadOutput(body.slug, body.destDir);
        return replyJson(req, res, dl?.ok ? 200 : 400, dl);
      }

      if (req.method === "POST" && pathname === "/api/kaggle/credentials") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!kaggleCliBridge?.kaggleSaveCredentials) {
          return replyJson(req, res, 501, { ok: false, error: "Brak obsługi zapisu poświadczeń Kaggle w kaggle-bridge.cjs." });
        }
        const body = await readJsonBody(req);
        const saved = await kaggleCliBridge.kaggleSaveCredentials(body || {});
        return replyJson(req, res, saved?.ok ? 200 : 400, saved);
      }

      if (req.method === "DELETE" && pathname === "/api/kaggle/credentials") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (!kaggleCliBridge?.kaggleClearCredentials) {
          return replyJson(req, res, 501, { ok: false, error: "Brak obsługi czyszczenia poświadczeń Kaggle." });
        }
        const cleared = await kaggleCliBridge.kaggleClearCredentials();
        return replyJson(req, res, 200, cleared);
      }

      if (req.method === "POST" && pathname === "/api/kaggle/export-for-mobile") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (String(req.headers["x-jarvis-confirm-sync"] || "") !== "1") {
          return replyJson(req, res, 400, { ok: false, error: "Wymagany nagłówek potwierdzenia synchronizacji (X-Jarvis-Confirm-Sync: 1)." });
        }
        if (!kaggleCliBridge?.kaggleExportCredentialsForSync) {
          return replyJson(req, res, 501, { ok: false, error: "Brak eksportu poświadczeń Kaggle." });
        }
        res.setHeader("Cache-Control", "no-store");
        const exported = kaggleCliBridge.kaggleExportCredentialsForSync();
        return replyJson(req, res, exported?.ok ? 200 : 404, exported);
      }

      if (req.method === "POST" && pathname === "/api/credentials/export-for-mobile") {
        if (!requireBridgeOrchestrationAccess()) return;
        if (String(req.headers["x-jarvis-confirm-sync"] || "") !== "1") {
          return replyJson(req, res, 400, { ok: false, error: "Wymagany nagłówek potwierdzenia synchronizacji (X-Jarvis-Confirm-Sync: 1)." });
        }
        res.setHeader("Cache-Control", "no-store");
        const colabRaw = colabCliBridge?.readLocalGoogleColabToken ? colabCliBridge.readLocalGoogleColabToken() : null;
        const colabToken =
          colabRaw && colabRaw.ok && colabRaw.refreshToken && colabRaw.clientId
            ? {
                clientId: String(colabRaw.clientId),
                clientSecret: String(colabRaw.clientSecret || ""),
                refreshToken: String(colabRaw.refreshToken),
                quotaProject: String(colabRaw.quotaProject || ""),
                source: String(colabRaw.source || "colab-cli"),
              }
            : null;
        const kaggleRaw = kaggleCliBridge?.kaggleExportCredentialsForSync ? kaggleCliBridge.kaggleExportCredentialsForSync() : null;
        const kaggle =
          kaggleRaw && kaggleRaw.ok && kaggleRaw.credentialPayload
            ? {
                authMethod: String(kaggleRaw.authMethod || "basic"),
                username: String(kaggleRaw.username || ""),
                credentialPayload: String(kaggleRaw.credentialPayload),
              }
            : null;

        const envMap = {};
        const envCandidateFiles = [
          path.join(repoRoot, ".env"),
          path.join(os.homedir(), ".config", "jarvis", ".env"),
        ];
        for (const f of envCandidateFiles) {
          try {
            if (!fs.existsSync(f)) continue;
            const rawEnv = fs.readFileSync(f, "utf8");
            for (const line of rawEnv.split(/\r?\n/)) {
              const t = line.trim();
              if (!t || t.startsWith("#")) continue;
              const m = t.match(/^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.+)$/);
              if (!m) continue;
              const k = m[1];
              let v = m[2].trim();
              if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                v = v.slice(1, -1).trim();
              }
              if (v && !envMap[k]) envMap[k] = v;
            }
          } catch {
            /* ignore */
          }
        }
        const pickEnv = (names) => {
          for (const n of names) {
            const v = String(envMap[n] || process.env[n] || "").trim();
            if (v && !/^your[-_]|placeholder|changeme/i.test(v)) return v;
          }
          return "";
        };
        const envKeys = {
          gemini: pickEnv(["GEMINI_API_KEYS", "GEMINI_API_KEY", "VITE_GEMINI_API_KEY"]),
          openrouter: pickEnv(["JARVIS_OPENROUTER_KEY", "OPENROUTER_API_KEY", "VITE_OPENROUTER_API_KEY"]),
          groq: pickEnv(["GROQ_API_KEY", "VITE_GROQ_API_KEY"]),
          cerebras: pickEnv(["CEREBRAS_API_KEY", "VITE_CEREBRAS_API_KEY"]),
          mistral: pickEnv(["MISTRAL_API_KEY", "VITE_MISTRAL_API_KEY"]),
          anthropic: pickEnv(["ANTHROPIC_API_KEY", "CLAUDE_API_KEY"]),
          xai: pickEnv(["XAI_API_KEY", "GROK_API_KEY"]),
          nvidia: pickEnv(["NVIDIA_API_KEY", "NGC_API_KEY"]),
          modalUrl: pickEnv(["JARVIS_MODAL_URL", "MODAL_URL"]),
          modalKey: pickEnv(["MODAL_API_KEY", "VLLM_API_KEY"]),
        };
        for (const k of Object.keys(envKeys)) {
          if (!envKeys[k]) delete envKeys[k];
        }
        const ok = Boolean(colabToken || kaggle || Object.keys(envKeys).length > 0);
        return replyJson(req, res, 200, { ok, colabToken, kaggle, envKeys });
      }

      if (req.method === "GET" && pathname === "/api/modal/status") {
        return replyJson(req, res, 200, { ok: true, modal: publicModalState() });
      }

      if (req.method === "POST" && pathname === "/api/modal/connect") {
        const body = await readJsonBody(req);
        const rawBrain = String(body.brainUrl || body.url || body.endpoint || "").trim();
        const rawVoice = String(body.voiceUrl || "").trim();
        const modalToken = String(body.token || body.apiKey || "").trim();
        const cleanBrain = rawBrain.replace(/\/+$/, "").replace(/\/v1(?:\/chat\/completions)?$/i, "");
        const cleanVoice = rawVoice.replace(/\/+$/, "").replace(/\/v1\/(?:stt|tts|duplex)$/i, "");
        if (!cleanBrain && !cleanVoice) {
          return replyJson(req, res, 400, { ok: false, error: "Podaj `brainUrl` lub `voiceUrl` do połączenia Modal Live." });
        }
        if ((cleanBrain && isForbiddenEndpointUrl(cleanBrain)) || (cleanVoice && isForbiddenEndpointUrl(cleanVoice))) {
          return replyJson(req, res, 400, { ok: false, error: "Odrzucono zablokowany adres endpointu Modal." });
        }
        const probe = body.verify === false
          ? { ok: true, latencyMs: 0, model: body.model || "", gpu: body.gpu || "Modal L4/A100", voiceAsr: Boolean(cleanVoice), voiceTts: Boolean(cleanVoice) }
          : await probeModalRuntime({ brainEndpoint: cleanBrain, voiceEndpoint: cleanVoice, apiKey: modalToken });
        if (!probe?.ok) {
          return replyJson(req, res, 502, { ok: false, error: redactSecrets(probe?.error || "Modal Live niedostępny.") });
        }
        const resolvedModel = String(body.model || probe.model || "qwen3-32b-awq").trim();
        modalRuntime = {
          connected: true,
          brainEndpoint: cleanBrain,
          voiceEndpoint: cleanVoice,
          model: resolvedModel,
          gpu: String(body.gpu || probe.gpu || "Modal Serverless GPU"),
          voiceTts: Boolean(cleanVoice && (probe.voiceTts !== false)),
          voiceAsr: Boolean(cleanVoice && (probe.voiceAsr !== false)),
          ttsVoice: String(body.ttsVoice || "pl-PL-MarekNeural").trim(),
          connectedAt: Date.now(),
          latencyMs: probe.latencyMs ?? null,
          apiKey: modalToken,
        };
        if (cleanBrain) {
          profilesConfig.manual_model_override = {
            model: resolvedModel,
            provider: "openai_compatible",
            endpoint: `${cleanBrain}/v1`,
            ...(modalToken ? { apiKey: modalToken } : {}),
          };
        }
        lastMetrics.activeModel = resolvedModel;
        lastMetrics.activeProvider = "modal";
        return replyJson(req, res, 200, { ok: true, modal: publicModalState() });
      }

      if (req.method === "POST" && pathname === "/api/modal/disconnect") {
        const wasModalUrl = modalRuntime.brainEndpoint && profilesConfig.manual_model_override?.endpoint?.startsWith(modalRuntime.brainEndpoint);
        modalRuntime = {
          connected: false,
          brainEndpoint: "",
          voiceEndpoint: "",
          model: "",
          gpu: "",
          voiceTts: false,
          voiceAsr: false,
          ttsVoice: "pl-PL-MarekNeural",
          connectedAt: null,
          latencyMs: null,
          apiKey: "",
        };
        if (wasModalUrl) {
          profilesConfig.manual_model_override = null;
          lastMetrics.activeModel = profilesConfig.profiles?.FAST?.model || "qwen3:4b-instruct-2507-q4_K_M";
          lastMetrics.activeProvider = profilesConfig.profiles?.FAST?.provider || "ollama";
        }
        return replyJson(req, res, 200, { ok: true, modal: publicModalState() });
      }

      if (req.method === "POST" && pathname === "/api/sessions/import") {
        const body = await readJsonBody(req);
        const sid = String(body.sessionId || `live_${Date.now()}`).trim();
        const title = String(body.title || body.activeGoal || "Sesja zaimportowana").slice(0, 120);
        memoryStore.ensureSession(sid, { title });
        const existingHist = memoryStore.getSessionHistory(sid, 120);
        const existingKeys = new Set(existingHist.turns.map((t) => `${t.role}::${t.content}`));
        let importedTurns = 0;
        const incomingTurns = Array.isArray(body.turns) ? body.turns : [];
        for (const t of incomingTurns) {
          if (!t || typeof t !== "object") continue;
          const role = t.role === "assistant" ? "assistant" : "user";
          const content = String(t.content || "").trim();
          if (!content) continue;
          const k = `${role}::${content}`;
          if (existingKeys.has(k)) continue;
          existingKeys.add(k);
          memoryStore.saveTurn(sid, {
            role,
            content,
            spokenText: String(t.spokenText || content),
            interrupted: Boolean(t.interrupted),
            mode: String(t.mode || "AUTO"),
            model: String(t.model || body.activeProvider || ""),
          });
          importedTurns += 1;
        }
        let importedFacts = 0;
        const facts = [
          ...(Array.isArray(body.memoryFacts) ? body.memoryFacts : []),
          ...(body.activeGoal ? [`Cel sesji: ${String(body.activeGoal)}`] : []),
          ...(body.summary ? [`Podsumowanie transferu kontekstu: ${String(body.summary)}`] : []),
        ];
        for (const f of facts) {
          const textFact = String(f || "").trim();
          if (textFact.length < 4) continue;
          const item = memoryStore.addMemory({
            category: "project",
            key: `handoff_${sid.slice(0, 16)}`,
            content: textFact,
            importance: 0.85,
            sourceSession: sid,
          });
          if (item) importedFacts += 1;
        }
        return replyJson(req, res, 200, {
          ok: true,
          sessionId: sid,
          importedTurns,
          importedFacts,
          totalTurns: memoryStore.getSessionHistory(sid, 120).turns.length,
        });
      }

      if (req.method === "GET" && pathname === "/api/sessions") {
        return replyJson(req, res, 200, { ok: true, sessions: memoryStore.listSessions(30) });
      }

      const histMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/history$/);
      if (req.method === "GET" && histMatch) {
        const sid = decodeURIComponent(histMatch[1]);
        return replyJson(req, res, 200, { ok: true, ...memoryStore.getSessionHistory(sid, 40) });
      }

      if (req.method === "GET" && pathname === "/api/memory") {
        const q = urlObj.searchParams.get("q") || "";
        const category = urlObj.searchParams.get("category") || "";
        if (q.trim()) {
          const items = await memoryStore.retrieveContext(q, 20);
          return replyJson(req, res, 200, { ok: true, items, stats: memoryStore.stats() });
        }
        const items = memoryStore.listMemories({ category, limit: 150 });
        return replyJson(req, res, 200, { ok: true, items, stats: memoryStore.stats() });
      }

      if (req.method === "POST" && pathname === "/api/memory") {
        const body = await readJsonBody(req);
        const item = memoryStore.addMemory({
          category: body.category || "project",
          key: body.key || "",
          content: body.content || "",
          importance: typeof body.importance === "number" ? body.importance : 0.85,
          sourceSession: body.sessionId || "manual",
        });
        if (!item) return replyJson(req, res, 400, { ok: false, error: "Treść wspomnienia jest za krótka lub pusta." });
        return replyJson(req, res, 201, { ok: true, item });
      }

      if (req.method === "POST" && pathname === "/api/memory/forget") {
        const body = await readJsonBody(req);
        const query = String(body.query || body.key || "").trim();
        if (!query) return replyJson(req, res, 400, { ok: false, error: "Brak frazy do zapomnienia." });
        const result = typeof memoryStore.forgetByQuery === "function"
          ? memoryStore.forgetByQuery(query)
          : { removed: 0, ids: [] };
        return replyJson(req, res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/api/memory/remember-forever") {
        const body = await readJsonBody(req);
        const text = String(body.text || body.content || body.value || "").trim();
        if (!text) return replyJson(req, res, 400, { ok: false, error: "Brak treści do zapamiętania na zawsze." });
        const item = typeof memoryStore.rememberForever === "function"
          ? memoryStore.rememberForever(text, body.sessionId || "owner_forever")
          : memoryStore.addMemory({ category: "forever", content: text, importance: 1.0, sourceSession: body.sessionId || "owner_forever" });
        return replyJson(req, res, 201, { ok: Boolean(item), item });
      }

      const memIdMatch = pathname.match(/^\/api\/memory\/([^/]+)$/);
      if (memIdMatch) {
        const id = decodeURIComponent(memIdMatch[1]);
        if (req.method === "PUT") {
          const body = await readJsonBody(req);
          const item = memoryStore.updateMemory(id, body);
          if (!item) return replyJson(req, res, 404, { ok: false, error: "Nie znaleziono wspomnienia." });
          return replyJson(req, res, 200, { ok: true, item });
        }
        if (req.method === "DELETE") {
          const deleted = memoryStore.deleteMemory(id);
          return replyJson(req, res, deleted ? 200 : 404, { ok: deleted, id });
        }
      }

      const cfmMatch = pathname.match(/^\/api\/confirm\/([^/]+)$/);
      if (req.method === "POST" && cfmMatch) {
        const body = await readJsonBody(req);
        const resCfm = await toolBridge.resolveConfirmation(decodeURIComponent(cfmMatch[1]), Boolean(body.approved), {
          sessionId: String(body.sessionId || "").trim(),
          requireSessionMatch: true,
        });
        return replyJson(req, res, 200, resCfm);
      }

      if (req.method === "GET" && pathname === "/api/metrics") {
        return replyJson(req, res, 200, {
          ok: true,
          metrics: lastMetrics,
          metricsSummary: computeMetricsSummary(),
          hardware: probeHardwareMetrics(),
          memory: memoryStore.stats(),
        });
      }

      if (req.method === "GET" && pathname === "/api/tri-hemisphere/status") {
        return replyJson(req, res, 200, {
          ok: true,
          schemaVersion: "2.0.0",
          trust: trustDb.getTrustStats(),
        });
      }

      if (req.method === "GET" && pathname === "/api/tri-hemisphere/negative-knowledge") {
        const q = String(urlObj.searchParams.get("q") || "").trim();
        const envFp = String(urlObj.searchParams.get("env") || "").trim() || undefined;
        return replyJson(req, res, 200, {
          ok: true,
          entries: trustDb.lookupNegativeKnowledge(q, envFp),
        });
      }

      if (req.method === "POST" && pathname === "/api/tri-hemisphere/negative-knowledge") {
        const body = await readJsonBody(req);
        if (body.checkOnly) {
          const check = trustDb.evaluateHypothesisAttempt({
            envFingerprint: String(body.envFingerprint || "default"),
            hypothesis: String(body.hypothesis || ""),
            justificationForNewHypothesis: body.justificationForNewHypothesis ? String(body.justificationForNewHypothesis) : "",
          });
          return replyJson(req, res, 200, { ok: true, ...check });
        }
        const saved = trustDb.recordNegativeKnowledge({
          envFingerprint: String(body.envFingerprint || "default"),
          hypothesis: String(body.hypothesis || ""),
          action: String(body.action || ""),
          evidence: String(body.evidence || ""),
          revalidationCondition: String(body.revalidationCondition || ""),
        });
        return replyJson(req, res, 200, { ok: true, entry: saved });
      }

      if (req.method === "GET" && pathname === "/api/tri-hemisphere/contracts") {
        return replyJson(req, res, 200, {
          ok: true,
          contracts: trustDb.listTaskContracts(25),
        });
      }

      if (req.method === "POST" && pathname === "/api/tri-hemisphere/contracts") {
        const body = await readJsonBody(req);
        const contract = trustDb.saveTaskContract({
          goal: String(body.goal || ""),
          constraints: Array.isArray(body.constraints) ? body.constraints : [],
          passCriteria: Array.isArray(body.passCriteria) ? body.passCriteria : [],
          planOrDiff: String(body.planOrDiff || ""),
          logs: String(body.logs || ""),
          negKnowledgeHits: Array.isArray(body.negKnowledgeHits) ? body.negKnowledgeHits : [],
          verdict: String(body.verdict || ""),
          epistemicState: String(body.epistemicState || "unverified"),
        });
        return replyJson(req, res, 200, { ok: true, contract });
      }

      if (req.method === "GET" && pathname === "/api/cortex/state") {
        const refresh = urlObj.searchParams.get("refresh") === "1";
        const state = refresh ? await dualCortex.refreshSnapshot({ includeHeavy: false }) : dualCortex.getSnapshot();
        return replyJson(req, res, 200, { ok: true, state });
      }

      if (req.method === "POST" && pathname === "/api/cortex/command") {
        const body = await readJsonBody(req);
        const text = String(body.text || "").trim();
        const sid = String(body.sessionId || "rest_api").trim();
        if (!text) return replyJson(req, res, 400, { ok: false, error: "Brak polecenia tekstowego." });
        const pendingCfm = toolBridge.getPendingForSession(sid);
        const cfmVerdict = pendingCfm ? classifyLiveVoiceConfirmation(text) : "none";
        if (pendingCfm && (cfmVerdict === "yes" || cfmVerdict === "no")) {
          const approved = cfmVerdict === "yes";
          const resCfm = await toolBridge.resolveConfirmation(pendingCfm.confirmationId, approved, {
            sessionId: sid,
            requireSessionMatch: true,
          });
          const state = await dualCortex.refreshSnapshot({ includeHeavy: false });
          broadcastCortexState(state);
          return replyJson(req, res, 200, {
            ok: Boolean(resCfm.ok),
            handled: true,
            result: { ok: resCfm.ok, spokenSummary: resCfm.summary },
            steps: [],
            state,
          });
        }
        const steps = [];
        const callerIsLoopback = isLoopbackAddress(getRemoteAddr(req));
        const allowClientUnrestricted = callerIsLoopback || opts.allowLanUnrestricted === true;
        const useUnrestricted =
          body.unrestricted !== undefined
            ? Boolean(body.unrestricted) && allowClientUnrestricted
            : Boolean(defaultUnrestricted);
        const resCortex = await dualCortex.tryHandleVoiceTurn(text, {
          sessionId: sid,
          unrestricted: useUnrestricted,
          emitStep: (ev) => steps.push(ev),
        });
        const state = await dualCortex.refreshSnapshot({ includeHeavy: false });
        broadcastCortexState(state);
        return replyJson(req, res, 200, {
          ok: resCortex ? Boolean(resCortex.ok !== false) : false,
          handled: Boolean(resCortex),
          result: resCortex,
          steps,
          state,
        });
      }

      if (req.method === "POST" && pathname === "/api/cortex/handoff") {
        const body = await readJsonBody(req);
        const kind = String(body.kind || (/^https?:\/\//i.test(String(body.value || "")) ? "url" : "text"));
        const targetDevice = body.targetDevice === "ubuntu" ? "ubuntu" : "android";
        const item = dualCortex.worldState.addDropItem({
          kind,
          value: String(body.value || ""),
          title: String(body.title || ""),
          sourceDevice: targetDevice === "android" ? "ubuntu" : "android",
          targetDevice,
        });
        if (!item) return replyJson(req, res, 400, { ok: false, error: "Brak treści do przerzucenia." });
        const bound = server.address();
        const boundPort = typeof bound === "object" && bound ? bound.port : (port || 3230);
        item.dropUrl = `http://127.0.0.1:${boundPort}/api/cortex/drop/${item.id}`;
        let delivery = { ok: true, via: "drop-queue" };
        if (targetDevice === "android") {
          delivery = await dualCortex.androidBridge.deliverHandoffToAndroid(item);
        } else {
          await dualCortex.ubuntuDriver.writeUbuntuClipboard(item.value);
          if (item.kind === "url") await dualCortex.ubuntuDriver.openUbuntuUrl(item.value);
        }
        const state = dualCortex.getSnapshot();
        broadcastCortexState(state);
        return replyJson(req, res, 200, { ok: true, item, delivery, state });
      }

      const dropMatch = pathname.match(/^\/api\/cortex\/drop\/([^/]+)$/);
      if (req.method === "GET" && dropMatch) {
        const item = dualCortex.worldState.getDropItem(decodeURIComponent(dropMatch[1]));
        if (!item) return replyJson(req, res, 404, { ok: false, error: "Nie znaleziono elementu transferu." });
        return replyJson(req, res, 200, { ok: true, item });
      }

      return replyJson(req, res, 404, { ok: false, error: "Not found" });
    } catch (err) {
      return replyJson(req, res, 500, { ok: false, error: redactSecrets(err instanceof Error ? err.message : String(err)) });
    }
  });

  // === Full-Duplex WebSocket Server (/ws/live) + Zero-Leak Gemini Live Relay (/ws/gemini-live) ===
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const geminiRelayWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  let warmupAbort = null;

  geminiRelayWss.on("connection", (clientWs) => {
    const gKey = String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || "")
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("__jarvis_main_vault__:"))[0] || "";
    if (!gKey) {
      try { clientWs.close(1011, "Brak klucza Gemini w sejfie lokalnym."); } catch { /* ignore */ }
      return;
    }
    const upstreamUrl =
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
    const upstream = new WebSocket(upstreamUrl, {
      headers: { "x-goog-api-key": gKey },
    });
    const pendingMsgs = [];
    let upstreamOpen = false;
    const closeBoth = (code = 1000, reason = "") => {
      try { if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close(); } catch { /* ignore */ }
      try { if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) clientWs.close(code, reason); } catch { /* ignore */ }
    };
    upstream.on("open", () => {
      upstreamOpen = true;
      while (pendingMsgs.length > 0 && upstream.readyState === WebSocket.OPEN) {
        const item = pendingMsgs.shift();
        upstream.send(item.data, { binary: item.isBinary });
      }
    });
    upstream.on("message", (data, isBinary) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(data, { binary: isBinary });
      }
    });
    upstream.on("close", (code, reason) => {
      const safeCode = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 && code !== 1015 ? code : 1000;
      const safeReason = redactSecrets(Buffer.isBuffer(reason) ? reason.toString("utf8") : String(reason || "")).slice(0, 120);
      closeBoth(safeCode, safeReason);
    });
    upstream.on("error", () => {
      closeBoth(1011, "Gemini Live upstream error");
    });
    clientWs.on("message", (data, isBinary) => {
      if (upstreamOpen && upstream.readyState === WebSocket.OPEN) {
        upstream.send(data, { binary: isBinary });
      } else if (pendingMsgs.length < 32) {
        pendingMsgs.push({ data, isBinary });
      }
    });
    clientWs.on("close", () => closeBoth(1000, ""));
    clientWs.on("error", () => closeBoth(1011, "client error"));
  });

  const broadcastCortexState = (statePayload) => {
    const payload = JSON.stringify({ type: "cortex_state", state: statePayload || dualCortex.getSnapshot() });
    for (const client of wss.clients) {
      if (client.readyState === client.OPEN) {
        try { client.send(payload); } catch { /* ignore */ }
      }
    }
  };

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        try { client.terminate(); } catch { /* ignore */ }
        continue;
      }
      client.isAlive = false;
      try { client.ping(); } catch { /* ignore */ }
    }
  }, 15_000);
  heartbeatInterval.unref?.();

  server.on("upgrade", (req, socket, head) => {
    const urlObj = new URL(req.url || "/", `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port || 3230}`);
    const remoteAddr = getRemoteAddr(req);

    // Zero-Leak przekaźnik Gemini Live (/ws/gemini-live): WYŁĄCZNIE loopback + ważny token sesji.
    if (urlObj.pathname === "/ws/gemini-live") {
      const relayOk =
        isLoopbackAddress(remoteAddr) &&
        isAllowedHostHeader(req.headers.host, false) &&
        isLocalOrigin(req.headers.origin, false);
      const tok = extractReqToken(req, urlObj);
      if (!relayOk || !isValidTokenOrTicket(tok, { consumeTicket: true })) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      geminiRelayWss.handleUpgrade(req, socket, head, (ws) => {
        geminiRelayWss.emit("connection", ws, req, urlObj);
      });
      return;
    }

    const transportAllowed =
      urlObj.pathname === "/ws/live" &&
      isAllowedRemoteIp(remoteAddr) &&
      isAllowedHostHeader(req.headers.host, allowLan) &&
      isLocalOrigin(req.headers.origin, allowLan);
    if (!transportAllowed) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const providedTok = extractReqToken(req, urlObj);
    let preAuthorized = false;
    if (providedTok) {
      if (!isValidTokenOrTicket(providedTok, { consumeTicket: true })) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      preAuthorized = true;
    }
    if (wss.clients.size >= MAX_WS_CLIENTS) {
      socket.write("HTTP/1.1 429 Too Many Connections\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws._jarvisAuthorized = preAuthorized;
      ws._jarvisIsLoopback = isLoopbackAddress(getRemoteAddr(req));
      wss.emit("connection", ws, req, urlObj);
    });
  });

  wss.on("connection", (ws, _req, urlObj) => {
    let sessionId = urlObj.searchParams.get("sessionId") || `live_${Date.now()}`;
    memoryStore.ensureSession(sessionId);
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });

    const vad = new StreamingVad({
      ...profilesConfig.vad,
      ...(opts.vadOptions || {}),
    });

    let requestedMode = profilesConfig.active_mode || "auto";
    const allowWsUnrestricted = Boolean(ws._jarvisIsLoopback) || opts.allowLanUnrestricted === true;
    let sessionStance = "companion_debate";
    let sessionIncognito = false;
    const incognitoTurns = [];
    const saveTurnSafe = (payload) => {
      if (sessionIncognito) {
        incognitoTurns.push({
          role: payload.role === "assistant" ? "assistant" : "user",
          content: String(payload.content || ""),
          spokenText: String(payload.spokenText || payload.content || ""),
          interrupted: Boolean(payload.interrupted),
        });
        if (incognitoTurns.length > 40) incognitoTurns.splice(0, incognitoTurns.length - 40);
        return;
      }
      memoryStore.saveTurn(sessionId, payload);
    };
    let sessionUnrestricted = Boolean(
      defaultUnrestricted ||
        (allowWsUnrestricted && String(urlObj.searchParams.get("autonomy") || "").trim().toUpperCase() === "UNRESTRICTED"),
    );
    let activePersona = String(urlObj.searchParams.get("persona") || "natural").trim().toLowerCase();
    let preferredTtsEngine = profilesConfig.tts?.engine || "auto";
    let muted = false;
    let assistantSpeaking = false;
    let clientPlaybackActive = false;
    let playbackTailTimer = null;
    let lastTtsEndedTurnId = 0;
    let activeTurnId = 0;
    let asrSeq = 0;
    let activeAbort = null;
    let activeSpokenSentences = [];
    let activeInFlightSentence = "";
    let activeGeneratedText = "";
    let lastCutOffContinuation = "";
    let activeTurnMeta = null;
    let pendingHintText = null;
    let pendingImage = null;

    const clearPlaybackTail = () => {
      if (playbackTailTimer) {
        clearTimeout(playbackTailTimer);
        playbackTailTimer = null;
      }
      clientPlaybackActive = false;
    };

    const schedulePlaybackTail = (endedTurnId, audioBytes) => {
      clearPlaybackTail();
      lastTtsEndedTurnId = endedTurnId;
      if (!audioBytes || audioBytes <= 0) return;
      clientPlaybackActive = true;
      const tailMs = Math.min(2500, Math.max(150, Math.round((audioBytes / 48000) * 1000)));
      playbackTailTimer = setTimeout(() => {
        clientPlaybackActive = false;
        playbackTailTimer = null;
      }, tailMs);
      playbackTailTimer.unref?.();
    };

    const sendEvent = (obj) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(obj));
      }
    };

    const sendAudioChunk = (turnId, sampleRate, pcmBuf) => {
      if (ws.readyState === ws.OPEN && turnId === activeTurnId) {
        ws.send(framePcmAudioPacket(turnId, sampleRate, pcmBuf));
      }
    };

    // Natychmiastowy BARGE-IN: przerwij LLM + TTS, zachowaj wypowiedziany prefiks, wyczyść kolejkę
    const triggerBargeIn = (source = "vad") => {
      const t0 = performance.now();
      const cancelledTurnId = activeTurnId;
      const hadActive = Boolean(activeAbort || assistantSpeaking);
      activeTurnId += 1;
      assistantSpeaking = false;
      clearPlaybackTail();
      dualCortex.executor.onBargeIn(sessionId, source);

      if (activeAbort) {
        try { activeAbort.abort(); } catch { /* ignore */ }
        activeAbort = null;
      }

      const spokenPrefix =
        activeSpokenSentences.join(" ").trim() ||
        (hadActive && activeInFlightSentence ? activeInFlightSentence.trim() : "");
      const cutOffUnheard = hadActive ? computeCutOffUnheard(activeGeneratedText, spokenPrefix) : "";
      if (hadActive && cutOffUnheard) {
        lastCutOffContinuation = cutOffUnheard;
      }
      if (hadActive && spokenPrefix) {
        saveTurnSafe({
          role: "assistant",
          content: cutOffUnheard
            ? `[SPOKEN] ${spokenPrefix}\n[CUT_OFF_UNHEARD] ${cutOffUnheard}`
            : `${spokenPrefix} [przerwano przez użytkownika]`,
          spokenText: spokenPrefix,
          interrupted: true,
          mode: activeTurnMeta?.mode || "FAST",
          model: activeTurnMeta?.model || "",
          latencyMs: activeTurnMeta?.latencyMs || 0,
        });
      }
      activeSpokenSentences = [];
      activeInFlightSentence = "";
      activeGeneratedText = "";
      activeTurnMeta = null;

      const stopLatencyMs = Number((performance.now() - t0).toFixed(2));
      lastMetrics = { ...lastMetrics, bargeInStopMs: stopLatencyMs };
      sendEvent({
        type: "barge_in_ack",
        source,
        cancelledTurnId,
        newTurnId: activeTurnId,
        spokenPrefix,
        cutOffUnheard,
        stopLatencyMs,
      });
    };

    // Główny potok: Tekst (po ASR lub text_turn) -> Bramka potwierdzenia / Narzędzia -> RAG -> Router -> Streaming LLM -> Sentence TTS
    const processUtterance = async (userText, { asrMs = 0, vadMs = 0, asrEngineName = "text", modeOverride = null } = {}) => {
      const cleanText = String(userText || "").trim();
      if (!cleanText) return;

      // CINEMA-DUPLEX: polskie przytaknięcie („mhm”, „ok”, „jasne”) NIE przerywa mówienia
      if ((activeAbort || assistantSpeaking || clientPlaybackActive) && BACKCHANNEL_ONLY_RE.test(cleanText)) {
        sendEvent({ type: "backchannel_ack", text: cleanText, turnId: activeTurnId });
        return;
      }

      // Jeśli trwała poprzednia tura, natychmiast ją przerwij (pełny full-duplex)
      if (activeAbort || assistantSpeaking) {
        triggerBargeIn("new_utterance");
      } else if (clientPlaybackActive) {
        clearPlaybackTail();
      }

      const turnId = ++activeTurnId;
      const turnStart = performance.now();
      const abortCtrl = new AbortController();
      activeAbort = abortCtrl;
      activeSpokenSentences = [];
      activeInFlightSentence = "";
      activeGeneratedText = "";

      sendEvent({ type: "asr_final", turnId, text: cleanText, asrMs, engine: asrEngineName });

      // CINEMA-DUPLEX (Resume-Cut-Thought): jednorazowe dokończenie wcześniej uciętej myśli
      if (lastCutOffContinuation && RESUME_CUT_THOUGHT_RE.test(cleanText)) {
        const resumeText = lastCutOffContinuation;
        lastCutOffContinuation = "";
        await speakDirectReply(turnId, resumeText, abortCtrl.signal, {
          mode: "FAST",
          model: "resume_cut_thought",
          turnStart,
          vadMs,
          asrMs,
        });
        return;
      }

      // 1) Sprawdź, czy użytkownik odpowiada na oczekujące potwierdzenie niebezpiecznej akcji
      const pendingCfm = toolBridge.getPendingForSession(sessionId);
      if (pendingCfm) {
        const cfmVerdict = classifyLiveVoiceConfirmation(cleanText);
        if (cfmVerdict === "unclear") {
          await speakDirectReply(
            turnId,
            "Usłyszałem sprzeczne potwierdzenie — dla bezpieczeństwa nie wykonałem akcji. Powiedz wyraźnie „dawaj” albo „anuluj”.",
            abortCtrl.signal,
            { mode: "FAST", model: "security_gate", turnStart, vadMs, asrMs },
          );
          return;
        }
        if (cfmVerdict === "yes" || cfmVerdict === "no") {
          const approved = cfmVerdict === "yes";
          const resCfm = await toolBridge.resolveConfirmation(pendingCfm.confirmationId, approved, {
            sessionId,
            requireSessionMatch: true,
          });
          sendEvent({ type: "tool_result", turnId, confirmationId: pendingCfm.confirmationId, ...resCfm });
          await speakDirectReply(turnId, resCfm.summary, abortCtrl.signal, { mode: "FAST", model: "security_gate", turnStart, vadMs, asrMs });
          return;
        }
      }

      // 1b) Głosowe nadawanie / cofanie rozszerzonych uprawnień sesji (z zachowaniem twardych barier!)
      const autonomyCmd = parseLiveAutonomyCommand(cleanText);
      if (autonomyCmd === "grant_session") {
        const canGrant = allowWsUnrestricted;
        if (canGrant) {
          sessionUnrestricted = true;
          sendEvent({ type: "autonomy_mode_changed", unrestricted: true, source: "voice", hardBarriersIntact: true });
          await speakDirectReply(
            turnId,
            "Włączyłem rozszerzone uprawnienia na tę sesję — akcje robocze i systemowe wykonuję płynnie, a ochrona haseł, 2FA, sekretów i płatności pozostaje nienaruszona.",
            abortCtrl.signal,
            { mode: "FAST", model: "security_gate", turnStart, vadMs, asrMs },
          );
        } else {
          await speakDirectReply(
            turnId,
            "Ze względów bezpieczeństwa pełne uprawnienia sesji mogę włączyć tylko z lokalnego komputera.",
            abortCtrl.signal,
            { mode: "FAST", model: "security_gate", turnStart, vadMs, asrMs },
          );
        }
        return;
      }
      if (autonomyCmd === "revoke_session") {
        sessionUnrestricted = false;
        sendEvent({ type: "autonomy_mode_changed", unrestricted: false, source: "voice", hardBarriersIntact: true });
        await speakDirectReply(
          turnId,
          "Wróciłem do trybu bezpiecznego — przed ważnymi zmianami ponownie poproszę o Twoje potwierdzenie głosem.",
          abortCtrl.signal,
          { mode: "FAST", model: "security_gate", turnStart, vadMs, asrMs },
        );
        return;
      }

      // 1c) Przełącznik nastawienia rozmowy: „przestań dyskutować, tylko zrób…” ⇄ „pogadajmy”
      const stanceCmd = parseLiveStanceOverride(cleanText);
      let effectiveText = cleanText;
      if (stanceCmd.switchedTo) {
        sessionStance = stanceCmd.switchedTo;
        sendEvent({ type: "stance_changed", stance: sessionStance, source: "voice" });
        if (stanceCmd.pureSwitch) {
          await speakDirectReply(turnId, stanceCmd.ackPl, abortCtrl.signal, {
            mode: "FAST",
            model: "stance_switch",
            turnStart,
            vadMs,
            asrMs,
          });
          return;
        }
        if (stanceCmd.strippedCommand) {
          effectiveText = stanceCmd.strippedCommand;
        }
      }

      // 1d) Głosowy Tryb Incognito (zero pamięci i zero zapisu na dysk)
      const incCmd = parseLiveIncognitoCommand(cleanText);
      if (incCmd === "enable") {
        sessionIncognito = true;
        incognitoTurns.length = 0;
        sendEvent({ type: "incognito_changed", enabled: true, source: "voice" });
        await speakDirectReply(
          turnId,
          "Tryb incognito włączony. Ta rozmowa żyje wyłącznie w pamięci RAM — nie zapisuję historii ani wspomnień.",
          abortCtrl.signal,
          { mode: "FAST", model: "incognito_gate", turnStart, vadMs, asrMs },
        );
        return;
      }
      if (incCmd === "disable") {
        sessionIncognito = false;
        incognitoTurns.length = 0;
        sendEvent({ type: "incognito_changed", enabled: false, source: "voice" });
        await speakDirectReply(
          turnId,
          "Wyłączyłem tryb incognito i wyczyściłem bufor RAM. Wracamy do normalnej rozmowy z pamięcią.",
          abortCtrl.signal,
          { mode: "FAST", model: "incognito_gate", turnStart, vadMs, asrMs },
        );
        return;
      }

      // 2) Zapisz wypowiedź użytkownika w pamięci krótkoterminowej (lub wyłącznie w RAM w trybie Incognito)
      saveTurnSafe({ role: "user", content: cleanText, mode: requestedMode });

      // 3) Selektywna ekstrakcja faktów do pamięci długoterminowej (pominięta w trybie Incognito!)
      if (!sessionIncognito) {
        const forgetVoiceMatch = cleanText.match(/^(?:(?:hej|ok|ej)\s+)?(?:jarvis[, ]+)?(?:zapomnij|usu[ńn]\s+z\s+pami[ęe]ci|wykasuj\s+z\s+pami[ęe]ci)(?:\s+wszystko\s+o|\s+o\s+tym\s+[żz]e|\s+o|\s+[żz]e|\s*[:,])?\s+(.+)/i);
        const foreverVoiceMatch = cleanText.match(/\bzapami[ęe]taj(?:\s+to)?\s+na\s+(?:zawsze|sta[łl]e)(?:\s*[:,]|\s+[żz]e|\s+i[żz])?\s+(.+)/i);
        if (forgetVoiceMatch && forgetVoiceMatch[1] && typeof memoryStore.forgetByQuery === "function") {
          const forgotten = memoryStore.forgetByQuery(forgetVoiceMatch[1].trim());
          if (forgotten && forgotten.removed > 0) {
            sendEvent({ type: "memory_forgotten", turnId, removed: forgotten.removed, ids: forgotten.ids });
          }
        } else if (foreverVoiceMatch && foreverVoiceMatch[1] && typeof memoryStore.rememberForever === "function") {
          const savedForever = memoryStore.rememberForever(foreverVoiceMatch[1].trim(), sessionId);
          if (savedForever) {
            sendEvent({ type: "memory_saved", turnId, items: [savedForever], forever: true });
          }
        } else {
          const newlySaved = memoryStore.extractAndPersist(sessionId, cleanText);
          if (newlySaved.length) {
            sendEvent({ type: "memory_saved", turnId, items: newlySaved });
          }
        }
      }

      // 4) Router FAST / SMART / DEEP
      const route = routeVoiceIntent(effectiveText, {
        requestedMode: modeOverride || requestedMode,
        hasImage: Boolean(pendingImage),
        profilesConfig,
      });
      activeTurnMeta = { mode: route.mode, model: route.profile.model, latencyMs: 0 };
      sendEvent({
        type: "route_decision",
        turnId,
        mode: route.mode,
        tier: route.tier,
        reason: route.reason,
        estimatedCostTier: route.estimatedCostTier,
        timeoutBudgetMs: route.timeoutBudgetMs,
        model: route.profile.model,
        provider: route.profile.provider,
      });

      // 5) Dual-Cortex (Ubuntu + Android OS/GUI/Audio/Handoff/Course-Correction) + narzędzia Jarvisa
      let toolContext = "";
      const cortexOutcome = await dualCortex.tryHandleVoiceTurn(effectiveText, {
        sessionId,
        signal: abortCtrl.signal,
        unrestricted: sessionUnrestricted,
        emitStep: (ev) => sendEvent({ type: "cortex_step", turnId, ...ev }),
      });
      if (cortexOutcome) {
        if ((abortCtrl.signal.aborted && !cortexOutcome.aborted) || turnId !== activeTurnId) return;
        broadcastCortexState();
        if (cortexOutcome.requiresConfirmation && cortexOutcome.ticket) {
          sendEvent({ type: "tool_confirmation_required", turnId, ...cortexOutcome.ticket });
          await speakDirectReply(turnId, cortexOutcome.spokenSummary, abortCtrl.signal, {
            mode: route.mode,
            model: "security_gate",
            turnStart,
            vadMs,
            asrMs,
          });
          return;
        }
        sendEvent({
          type: "tool_result",
          turnId,
          ok: cortexOutcome.ok !== false,
          tool: "dual_cortex",
          summary: cortexOutcome.spokenSummary,
          data: cortexOutcome.data,
        });
        if (cortexOutcome.directSpeak) {
          await speakDirectReply(turnId, cortexOutcome.spokenSummary, abortCtrl.signal, {
            mode: route.mode,
            model: "dual_cortex",
            turnStart,
            vadMs,
            asrMs,
          });
          return;
        }
        toolContext = cortexOutcome.toolContext || cortexOutcome.spokenSummary || "";
      }

      const toolIntent = cortexOutcome ? null : toolBridge.detectVoiceToolIntent(effectiveText);
      if (toolIntent) {
        if (toolIntent.requiresConfirmation) {
          if (sessionUnrestricted) {
            sendEvent({ type: "tool_call", turnId, tool: toolIntent.tool, args: toolIntent.args });
            const ticket = toolBridge.createConfirmation(toolIntent, sessionId);
            const autoRes = await toolBridge.resolveConfirmation(ticket.confirmationId, true, { sessionId });
            if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
            sendEvent({ type: "tool_result", turnId, ...autoRes });
            toolContext = autoRes.summary;
          } else {
            const ticket = toolBridge.createConfirmation(toolIntent, sessionId);
            sendEvent({ type: "tool_confirmation_required", turnId, ...ticket });
            const promptAsk = `Wymagane potwierdzenie bezpieczeństwa: ${ticket.summary} Powiedz „tak, potwierdzam” lub kliknij Potwierdź w panelu, albo powiedz „anuluj”.`;
            await speakDirectReply(turnId, promptAsk, abortCtrl.signal, { mode: route.mode, model: "security_gate", turnStart, vadMs, asrMs });
            return;
          }
        } else {
          sendEvent({ type: "tool_call", turnId, tool: toolIntent.tool, args: toolIntent.args });
          const toolRes = await toolBridge.executeSafeTool(
            toolIntent.tool,
            { ...toolIntent.args, sessionId },
            { signal: abortCtrl.signal },
          );
          if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
          sendEvent({ type: "tool_result", turnId, ...toolRes });
          if (toolRes.uiAction) {
            sendEvent({ type: "ui_action", turnId, action: toolRes.uiAction });
          }
          toolContext = toolRes.summary;
        }
      }

      // 6) Dłuższy kontekst: głęboki RAG z pamięci długoterminowej (POMIJANY w Incognito!) + do 24 wcześniejszych tur sesji + pełne podsumowanie
      const skipAutoRag = sessionIncognito || (route.mode === "FAST" && isShortGreetingOrAck(effectiveText)) || toolIntent?.tool === "recall_memory";
      const rawRagHits = skipAutoRag
        ? []
        : await memoryStore.retrieveContext(effectiveText, route.mode === "FAST" ? 4 : 8);
      if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
      const ragHits = route.mode === "FAST" ? rawRagHits.filter((m) => (m.score ?? 1) >= 0.25) : rawRagHits;
      const ragBlock = ragHits.length ? ragHits.map((m) => `- [${m.category}] ${m.content}`).join("\n") : "";
      const hist = sessionIncognito
        ? { session: { summary: "" }, turns: incognitoTurns }
        : memoryStore.getSessionHistory(sessionId, 32);
      const maxPrior = route.mode === "FAST" ? 8 : route.mode === "SMART" ? 16 : 24;
      const priorTurns = hist.turns.slice(0, -1).slice(-maxPrior).map((t) => ({
        role: t.role === "assistant" ? "assistant" : "user",
        content: (t.interrupted ? `${t.spokenText} [przerwano]` : t.content).slice(0, 650),
      }));
      const currentUserPrompt = buildVoiceTurnPrompt({
        userText: effectiveText,
        mode: route.mode,
        ragBlock,
        summaryBlock: (hist.session.summary || "").slice(0, 900),
        toolContext,
        stance: sessionStance,
      });

      const tunedNumPredict = sessionStance === "execute_now"
        ? 220
        : Math.max(route.profile.num_predict || 320, route.mode === "DEEP" ? 900 : 560);
      const llmMessages = [
        { role: "system", content: getVoicePersonaSystemPrompt(activePersona) },
        ...priorTurns,
        { role: "user", content: currentUserPrompt },
      ];
      pendingImage = null;

      // 7) Lookahead-1 pipelined TTS (monotoniczne indeksy, bramkowanie playDonePromises[idx-2])
      let ttsChain = Promise.resolve();
      const playDonePromises = [];
      let nextTtsIdx = 0;
      let firstAudioMs = null;
      let firstTtsChunkMs = null;
      let usedTtsEngine = "builtin_pcm";
      let sentAudioBytes = 0;

      const ensureTtsStarted = () => {
        if (!assistantSpeaking) {
          assistantSpeaking = true;
          sendEvent({ type: "tts_start", turnId, sampleRate: 24000 });
        }
      };

      const emitAudio = (pcmBuf) => {
        if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
        if (firstAudioMs === null) {
          firstAudioMs = Math.round(performance.now() - turnStart);
        }
        sentAudioBytes += pcmBuf.length;
        sendAudioChunk(turnId, 24000, pcmBuf);
      };

      const enqueueSentenceTts = (sentence) => {
        if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
        const idx = nextTtsIdx++;
        sendEvent({ type: "llm_sentence", turnId, index: idx, text: sentence });

        const prevPlayDone = idx >= 2 ? (playDonePromises[idx - 2] ?? Promise.resolve()) : Promise.resolve();
        let resolvePlayDone = null;
        playDonePromises[idx] = new Promise((resolve) => {
          resolvePlayDone = resolve;
        });

        let directMode = false;
        const preBuffered = [];

        const synthPromise = prevPlayDone
          .then(async () => {
            if (abortCtrl.signal.aborted || turnId !== activeTurnId) {
              return { aborted: true, engine: usedTtsEngine, firstChunkMs: 0 };
            }
            const remoteVoice = resolveActiveRemoteVoice();
            return ttsEngine.synthesizeSentenceStream(sentence, {
              signal: abortCtrl.signal,
              preferredEngine: preferredTtsEngine,
              ...(remoteVoice && remoteVoice.remoteEndpoint
                ? {
                    remoteEndpoint: remoteVoice.remoteEndpoint,
                    remoteToken: remoteVoice.remoteToken,
                    remoteProtocol: remoteVoice.remoteProtocol,
                    voice: remoteVoice.voice,
                  }
                : {}),
              onChunk: (pcmBuf) => {
                if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
                if (directMode) {
                  ensureTtsStarted();
                  emitAudio(pcmBuf);
                } else {
                  preBuffered.push(pcmBuf);
                }
              },
            });
          })
          .catch((err) => {
            if (!abortCtrl.signal.aborted && turnId === activeTurnId) {
              sendEvent({ type: "tts_notice", turnId, error: redactSecrets(err instanceof Error ? err.message : String(err)) });
            }
            return { aborted: true, engine: usedTtsEngine, firstChunkMs: 0 };
          });

        ttsChain = ttsChain
          .then(async () => {
            if (abortCtrl.signal.aborted || turnId !== activeTurnId) return;
            activeInFlightSentence = sentence;
            ensureTtsStarted();
            directMode = true;
            while (preBuffered.length > 0) {
              const buf = preBuffered.shift();
              emitAudio(buf);
            }
            const tRes = await synthPromise;
            if (tRes?.engine) usedTtsEngine = tRes.engine;
            if (firstTtsChunkMs === null && tRes?.firstChunkMs > 0) firstTtsChunkMs = tRes.firstChunkMs;
            if (!tRes?.aborted && !abortCtrl.signal.aborted && turnId === activeTurnId) {
              activeSpokenSentences.push(sentence);
            }
            if (activeInFlightSentence === sentence) activeInFlightSentence = "";
          })
          .catch((err) => {
            if (!abortCtrl.signal.aborted && turnId === activeTurnId) {
              sendEvent({ type: "tts_notice", turnId, error: redactSecrets(err instanceof Error ? err.message : String(err)) });
            }
          })
          .finally(() => {
            resolvePlayDone?.();
          });
      };

      const llmRes = await streamVoiceLlm({
        messages: llmMessages,
        profile: { ...route.profile, num_predict: tunedNumPredict },
        mode: route.mode,
        firstChunkMaxChars: profilesConfig.tts?.first_chunk_max_chars || 42,
        timeoutBudgetMs: route.timeoutBudgetMs,
        signal: abortCtrl.signal,
        customStreamProvider: opts.customStreamProvider,
        localFallbackUrl: ollamaUrl,
        onToken: (delta, full) => {
          if (turnId === activeTurnId && !abortCtrl.signal.aborted) {
            if (typeof full === "string" && full.length > activeGeneratedText.length) {
              activeGeneratedText = full;
            }
            sendEvent({ type: "llm_token", turnId, delta, full });
          }
        },
        onSentence: (sentence, idx) => {
          if (turnId === activeTurnId && !abortCtrl.signal.aborted && sentence) {
            if (activeGeneratedText.indexOf(sentence) < 0) {
              activeGeneratedText = activeGeneratedText ? `${activeGeneratedText} ${sentence}` : sentence;
            }
          }
          return enqueueSentenceTts(sentence, idx);
        },
      });

      await ttsChain;

      // Jeśli tura została przerwana przez barge-in, triggerBargeIn już zapisał spokenPrefix
      if (abortCtrl.signal.aborted || llmRes.aborted || turnId !== activeTurnId) {
        return;
      }

      assistantSpeaking = false;
      activeAbort = null;
      schedulePlaybackTail(turnId, sentAudioBytes);
      const totalMs = Math.round(performance.now() - turnStart);
      const finalSpoken = activeSpokenSentences.join(" ").trim() || cleanForSpokenPolish(llmRes.text);
      activeSpokenSentences = [];
      activeTurnMeta = null;

      saveTurnSafe({
        role: "assistant",
        content: llmRes.text,
        spokenText: finalSpoken,
        interrupted: false,
        mode: route.mode,
        model: llmRes.model,
        latencyMs: totalMs,
      });

      lastMetrics = {
        vadMs: Math.round(vadMs),
        asrMs: Math.round(asrMs),
        ttftMs: llmRes.ttftMs,
        ttsFirstChunkMs: firstTtsChunkMs ?? 0,
        totalFirstAudioMs: firstAudioMs ?? totalMs,
        totalTurnMs: totalMs,
        bargeInStopMs: lastMetrics.bargeInStopMs,
        activeMode: route.mode,
        activeModel: llmRes.model,
        activeProvider: llmRes.provider,
        ttsEngine: usedTtsEngine,
        asrEngine: asrEngineName,
        fellBack: llmRes.fellBack,
        fallbackReason: llmRes.fallbackReason ? redactSecrets(llmRes.fallbackReason) : null,
      };
      recordTurnMetrics(lastMetrics);

      sendEvent({ type: "tts_end", turnId, text: llmRes.text, spokenText: finalSpoken });
      sendEvent({
        type: "metrics",
        turnId,
        ...lastMetrics,
        metricsSummary: computeMetricsSummary(),
        hardware: probeHardwareMetrics(),
        memory: memoryStore.stats(),
      });
    };

    const speakDirectReply = async (turnId, text, signal, meta) => {
      const clean = cleanForSpokenPolish(text);
      activeSpokenSentences = [];
      activeInFlightSentence = clean;
      activeGeneratedText = clean;
      sendEvent({ type: "llm_token", turnId, delta: clean, full: clean });
      sendEvent({ type: "llm_sentence", turnId, index: 0, text: clean });
      assistantSpeaking = true;
      sendEvent({ type: "tts_start", turnId, sampleRate: 24000 });
      let directAudioBytes = 0;
      try {
        const remoteVoice = resolveActiveRemoteVoice();
        const tRes = await ttsEngine.synthesizeSentenceStream(clean, {
          signal,
          preferredEngine: preferredTtsEngine,
          ...(remoteVoice && remoteVoice.remoteEndpoint
            ? {
                remoteEndpoint: remoteVoice.remoteEndpoint,
                remoteToken: remoteVoice.remoteToken,
                remoteProtocol: remoteVoice.remoteProtocol,
                voice: remoteVoice.voice,
              }
            : {}),
          onChunk: (pcmBuf) => {
            directAudioBytes += pcmBuf.length;
            sendAudioChunk(turnId, 24000, pcmBuf);
          },
        });
        if (!signal.aborted && turnId === activeTurnId) {
          activeSpokenSentences.push(clean);
          schedulePlaybackTail(turnId, directAudioBytes);
          const totalMs = Math.round(performance.now() - meta.turnStart);
          saveTurnSafe({
            role: "assistant",
            content: clean,
            spokenText: clean,
            interrupted: false,
            mode: meta.mode,
            model: meta.model,
            latencyMs: totalMs,
          });
          sendEvent({ type: "tts_end", turnId, text: clean, spokenText: clean });
          sendEvent({
            type: "metrics",
            turnId,
            vadMs: Math.round(meta.vadMs || 0),
            asrMs: Math.round(meta.asrMs || 0),
            ttftMs: 1,
            ttsFirstChunkMs: tRes.firstChunkMs,
            totalFirstAudioMs: totalMs,
            activeMode: meta.mode,
            activeModel: meta.model,
            activeProvider: "local_gate",
            ttsEngine: tRes.engine,
            fellBack: false,
            hardware: probeHardwareMetrics(),
            memory: memoryStore.stats(),
          });
        }
      } finally {
        if (turnId === activeTurnId) {
          assistantSpeaking = false;
          activeInFlightSentence = "";
          if (activeAbort?.signal === signal) activeAbort = null;
        }
      }
    };

    let registeredPeerId = null;
    let wsAuthorized = Boolean(ws._jarvisAuthorized);
    let authDeadlineTimer = null;

    const emitSessionReady = () => {
      const restored = memoryStore.getSessionHistory(sessionId, 20);
      sendEvent({
        type: "session_ready",
        sessionId,
        version: VERSION,
        activeMode: requestedMode,
        profiles: profilesConfig.profiles,
        colabBenchmark: profilesConfig.colab_benchmark,
        colab: publicColabState(),
        modal: publicModalState(),
        restoredTurns: restored.turns,
        summary: restored.session.summary || "",
        memory: memoryStore.stats(),
        hardware: probeHardwareMetrics(),
        asr: asrEngine.capabilities,
        tts: ttsEngine.capabilities,
      });
      sendEvent({ type: "cortex_state", state: dualCortex.getSnapshot() });
    };

    if (wsAuthorized) {
      emitSessionReady();
    } else {
      authDeadlineTimer = setTimeout(() => {
        if (!wsAuthorized && ws.readyState === ws.OPEN) {
          try {
            ws.close(4401, "Unauthorized");
          } catch {
            /* ignore */
          }
        }
      }, 3000);
      authDeadlineTimer.unref?.();
      ws.once("close", () => {
        if (authDeadlineTimer) {
          clearTimeout(authDeadlineTimer);
          authDeadlineTimer = null;
        }
      });
    }

    ws.on("message", async (data, isBinary) => {
      try {
        if (!wsAuthorized) {
          if (isBinary) {
            try { ws.close(4401, "Unauthorized"); } catch { /* ignore */ }
            return;
          }
          const authMsg = JSON.parse(data.toString("utf8"));
          if (authMsg && authMsg.type === "auth" && isValidTokenOrTicket(String(authMsg.token || "").trim(), { consumeTicket: true })) {
            wsAuthorized = true;
            if (authDeadlineTimer) {
              clearTimeout(authDeadlineTimer);
              authDeadlineTimer = null;
            }
            sendEvent({ type: "auth_ok", sessionId });
            emitSessionReady();
            return;
          }
          sendEvent({ type: "error", message: "Brak autoryzacji WebSocket (4401)." });
          try { ws.close(4401, "Unauthorized"); } catch { /* ignore */ }
          return;
        }

        if (isBinary) {
          const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
          const events = vad.processChunk(buf, { assistantSpeaking: assistantSpeaking || clientPlaybackActive, muted });
          for (const ev of events) {
            if (ev.type === "barge_in") {
              sendEvent({ type: "vad_state", state: "barge_in", rms: ev.rms, engine: ev.engine, vadLatencyMs: ev.vadLatencyMs });
              triggerBargeIn("vad");
            } else if (ev.type === "speech_start") {
              sendEvent({ type: "vad_state", state: "speech_start", rms: ev.rms, engine: ev.engine, vadLatencyMs: ev.vadLatencyMs });
            } else if (ev.type === "speech_end") {
              sendEvent({ type: "vad_state", state: "speech_end", durationMs: ev.durationMs, engine: ev.engine, vadLatencyMs: ev.vadLatencyMs });
              const hint = pendingHintText;
              pendingHintText = null;
              const seq = ++asrSeq;
              const remoteVoiceAsr = resolveActiveRemoteVoice();
              const asr = await asrEngine.transcribe(ev.pcm, {
                sampleRate: 16000,
                hintText: hint,
                ...(remoteVoiceAsr && remoteVoiceAsr.remoteAsrUrl
                  ? {
                      remoteAsrUrl: remoteVoiceAsr.remoteAsrUrl,
                      remoteAsrToken: remoteVoiceAsr.remoteAsrToken,
                      remoteProtocol: remoteVoiceAsr.remoteProtocol,
                    }
                  : {}),
              });
              if (seq !== asrSeq || ws.readyState !== ws.OPEN) return;
              if (asr.text) {
                processUtterance(asr.text, { asrMs: asr.latencyMs, vadMs: ev.vadLatencyMs, asrEngineName: asr.engine }).catch((err) => {
                  sendEvent({ type: "error", message: redactSecrets(err instanceof Error ? err.message : String(err)) });
                });
              } else if (asr.error) {
                sendEvent({ type: "asr_notice", error: asr.error, engine: asr.engine });
              }
            }
          }
          return;
        }

        const msg = JSON.parse(data.toString("utf8"));
        switch (msg.type) {
          case "auth":
            sendEvent({ type: "auth_ok", sessionId });
            break;

          case "peer_hello": {
            const peerId = String(msg.peerId || `${msg.role || "peer"}_${sessionId}`).slice(0, 80);
            registeredPeerId = peerId;
            dualCortex.androidBridge.registerPeer(
              peerId,
              {
                role: msg.role || "mobile-pwa",
                sessionId,
                deviceName: msg.deviceName,
                capabilities: msg.capabilities,
                batteryPct: msg.batteryPct,
                activeApp: msg.activeApp,
                activeUrl: msg.activeUrl,
                clipboard: msg.clipboard,
                compactTree: msg.compactTree,
              },
              sendEvent,
            );
            const snap = await dualCortex.refreshSnapshot({ includeHeavy: false });
            broadcastCortexState(snap);
            break;
          }

          case "peer_state_sync":
            if (registeredPeerId) {
              dualCortex.androidBridge.updatePeerState(registeredPeerId, msg);
              const snap = await dualCortex.refreshSnapshot({ includeHeavy: false });
              broadcastCortexState(snap);
            }
            break;

          case "peer_rpc_result":
            dualCortex.androidBridge.resolvePeerRpc(msg.requestId, msg.result || { ok: Boolean(msg.ok), error: msg.error });
            break;

          case "cortex_handoff": {
            const targetDevice = msg.targetDevice === "ubuntu" ? "ubuntu" : "android";
            const item = dualCortex.worldState.addDropItem({
              kind: String(msg.kind || (/^https?:\/\//i.test(String(msg.value || "")) ? "url" : "text")),
              value: String(msg.value || ""),
              title: String(msg.title || ""),
              sourceDevice: targetDevice === "android" ? "ubuntu" : "android",
              targetDevice,
            });
            if (item) {
              if (targetDevice === "android") {
                await dualCortex.androidBridge.deliverHandoffToAndroid(item, { sessionId });
              } else {
                await dualCortex.ubuntuDriver.writeUbuntuClipboard(item.value);
                if (item.kind === "url") await dualCortex.ubuntuDriver.openUbuntuUrl(item.value);
              }
              const snap = dualCortex.getSnapshot();
              broadcastCortexState(snap);
            }
            break;
          }

          case "set_incognito":
            sessionIncognito = Boolean(msg.enabled);
            incognitoTurns.length = 0;
            sendEvent({ type: "incognito_changed", enabled: sessionIncognito, source: "ui" });
            break;

          case "set_stance":
            if (msg.stance === "execute_now" || msg.stance === "companion_debate") {
              sessionStance = msg.stance;
              sendEvent({ type: "stance_changed", stance: sessionStance, source: "ui" });
            }
            break;

          case "emergency_stop":
            triggerBargeIn("emergency_stop");
            sendEvent({ type: "cortex_step", turnId: activeTurnId, phase: "stop", kind: "emergency_stop", detail: "Awaryjny STOP wykonany.", ok: true, at: Date.now() });
            break;

          case "config":
            if (msg.mode) requestedMode = normalizeMode(msg.mode).toLowerCase();
            if (typeof msg.persona === "string" && msg.persona.trim()) {
              activePersona = msg.persona.trim().toLowerCase();
            }
            if (typeof msg.muted === "boolean") {
              if (msg.muted && !muted) vad.reset();
              muted = msg.muted;
            }
            if (msg.ttsEngine) preferredTtsEngine = String(msg.ttsEngine);
            if ("manualModel" in msg) {
              if (msg.manualModel && msg.manualEndpoint && isForbiddenEndpointUrl(msg.manualEndpoint)) {
                sendEvent({ type: "error", message: "Odrzucono zablokowany adres endpointu modelu." });
                break;
              }
              profilesConfig.manual_model_override = msg.manualModel
                ? {
                    model: String(msg.manualModel).trim(),
                    provider: String(msg.manualProvider || "ollama").trim(),
                    endpoint: String(msg.manualEndpoint || ollamaUrl).trim(),
                  }
                : null;
            }
            sendEvent({
              type: "config_ack",
              activeMode: requestedMode,
              activePersona,
              muted,
              ttsEngine: preferredTtsEngine,
              manualModelOverride: sanitizeManualOverride(profilesConfig.manual_model_override),
            });
            break;

          case "set_autonomy": {
            sessionUnrestricted =
              Boolean(defaultUnrestricted) ||
              (allowWsUnrestricted && String(msg.autonomyProfile || "").trim().toUpperCase() === "UNRESTRICTED");
            const reqProf = String(msg.autonomyProfile || "STANDARD").trim().toUpperCase();
            sendEvent({
              type: "autonomy_ack",
              autonomyProfile: sessionUnrestricted ? "UNRESTRICTED" : reqProf === "UNRESTRICTED" ? "STANDARD" : reqProf,
              unrestricted: sessionUnrestricted,
            });
            break;
          }

          case "barge_in":
            triggerBargeIn("client");
            break;

          case "playback_done":
            if (!msg.turnId || Number(msg.turnId) >= lastTtsEndedTurnId) {
              clearPlaybackTail();
            }
            break;

          case "audio_hint":
            pendingHintText = typeof msg.text === "string" ? msg.text : null;
            break;

          case "audio_eof": {
            const flushed = vad.flush();
            if (flushed) {
              sendEvent({ type: "vad_state", state: "speech_end", durationMs: flushed.durationMs, engine: flushed.engine });
              const hint = pendingHintText;
              pendingHintText = null;
              const seq = ++asrSeq;
              const remoteVoiceAsr = resolveActiveRemoteVoice();
              const asr = await asrEngine.transcribe(flushed.pcm, {
                sampleRate: 16000,
                hintText: hint,
                ...(remoteVoiceAsr && remoteVoiceAsr.remoteAsrUrl
                  ? {
                      remoteAsrUrl: remoteVoiceAsr.remoteAsrUrl,
                      remoteAsrToken: remoteVoiceAsr.remoteAsrToken,
                      remoteProtocol: remoteVoiceAsr.remoteProtocol,
                    }
                  : {}),
              });
              if (seq !== asrSeq || ws.readyState !== ws.OPEN) return;
              if (asr.text) {
                processUtterance(asr.text, { asrMs: asr.latencyMs, vadMs: flushed.vadLatencyMs, asrEngineName: asr.engine }).catch((err) => {
                  sendEvent({ type: "error", message: redactSecrets(err instanceof Error ? err.message : String(err)) });
                });
              }
            }
            break;
          }

          case "image_frame":
            pendingImage = typeof msg.data === "string" ? msg.data.slice(0, 2_000_000) : null;
            sendEvent({ type: "image_ack", ok: Boolean(pendingImage) });
            break;

          case "text_turn":
            processUtterance(String(msg.text || ""), {
              asrMs: 0,
              vadMs: 0,
              asrEngineName: "text_turn",
              modeOverride: msg.mode || null,
            }).catch((err) => {
              sendEvent({ type: "error", message: redactSecrets(err instanceof Error ? err.message : String(err)) });
            });
            break;

          case "confirm_tool": {
            const resCfm = await toolBridge.resolveConfirmation(String(msg.confirmationId || ""), Boolean(msg.approved), {
              sessionId,
              requireSessionMatch: true,
            });
            sendEvent({ type: "tool_result", confirmationId: msg.confirmationId, ...resCfm });
            if (activeAbort || assistantSpeaking) {
              triggerBargeIn("confirm_tool");
            }
            const cfmTurn = ++activeTurnId;
            const ctrl = new AbortController();
            activeAbort = ctrl;
            void speakDirectReply(cfmTurn, resCfm.summary, ctrl.signal, {
              mode: "FAST",
              model: "security_gate",
              turnStart: performance.now(),
              vadMs: 0,
              asrMs: 0,
            }).catch((err) => {
              sendEvent({ type: "error", message: redactSecrets(err instanceof Error ? err.message : String(err)) });
            });
            break;
          }

          case "session.resume":
          case "session_resume": {
            const targetSid = String(msg.sessionId || sessionId || "").trim();
            if (targetSid) sessionId = targetSid;
            memoryStore.ensureSession(sessionId, { title: String(msg.title || "Sesja wznowiona") });
            const resumeHist = memoryStore.getSessionHistory(sessionId, 40);
            sendEvent({
              type: "session_resumed",
              sessionId,
              restoredTurns: resumeHist.turns,
              summary: resumeHist.session.summary || "",
              colab: publicColabState(),
              modal: publicModalState(),
            });
            break;
          }

          case "ping":
            sendEvent({ type: "pong", at: Date.now() });
            break;

          default:
            sendEvent({ type: "error", message: `Nieznany typ zdarzenia WS: ${String(msg.type || "")}` });
        }
      } catch (err) {
        sendEvent({ type: "error", message: redactSecrets(err instanceof Error ? err.message : String(err)) });
      }
    });

    ws.on("close", () => {
      if (registeredPeerId) {
        dualCortex.androidBridge.unregisterPeer(registeredPeerId);
        registeredPeerId = null;
        broadcastCortexState();
      }
      clearPlaybackTail();
      if (activeAbort) {
        try { activeAbort.abort(); } catch { /* ignore */ }
        activeAbort = null;
      }
      // Zapisz stan kontekstu w SQLite (POMIJANE w Incognito — czyścimy bufor RAM!)
      const spokenPrefix = activeSpokenSentences.join(" ").trim();
      if (sessionIncognito) {
        incognitoTurns.length = 0;
      } else if (assistantSpeaking && spokenPrefix) {
        memoryStore.saveTurn(sessionId, {
          role: "assistant",
          content: `${spokenPrefix} [rozłączono]`,
          spokenText: spokenPrefix,
          interrupted: true,
          mode: activeTurnMeta?.mode || "FAST",
          model: activeTurnMeta?.model || "",
        });
      }
      assistantSpeaking = false;
    });
  });

  async function start() {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    const displayHost = host === "0.0.0.0" ? "127.0.0.1" : host;
    const url = `http://${displayHost}:${actualPort}`;
    const wsUrl = `ws://${displayHost}:${actualPort}/ws/live`;
    const netInfo = detectHostNetworkEndpoints(actualPort);
    const lanUrls = allowLan ? netInfo.lanUrls : [];
    const tailscaleUrls = allowLan ? netInfo.tailscaleUrls : [];
    const magicLink = allowLan ? buildHostMagicLinkServer(netInfo, token) : "";

    fs.mkdirSync(runtimeDir, { recursive: true });
    const connPath = path.join(runtimeDir, "connection.json");
    fs.writeFileSync(
      connPath,
      JSON.stringify({ ok: true, name: "JARVIS Live Voice", url, wsUrl, allowLan, lanUrls, tailscaleUrls, port: actualPort, token, pid: process.pid, startedAt: new Date().toISOString() }, null, 2),
      { encoding: "utf8", mode: 0o600 },
    );
    try { fs.chmodSync(connPath, 0o600); } catch { /* ignore */ }

    if (opts.warmup !== false && !opts.customStreamProvider) {
      const fastProfile = profilesConfig.profiles?.FAST;
      if (!fastProfile || fastProfile.provider === "ollama") {
        const warmupModel = fastProfile?.model || "qwen3:4b-instruct-2507-q4_K_M";
        const targetEndpoint = String(fastProfile?.endpoint || ollamaUrl).replace(/\/+$/, "");
        if (!isForbiddenEndpointUrl(targetEndpoint)) {
          warmupAbort = new AbortController();
          const warmupSignal = typeof AbortSignal.any === "function"
            ? AbortSignal.any([warmupAbort.signal, AbortSignal.timeout(4000)])
            : AbortSignal.timeout(4000);
          fetch(`${targetEndpoint}/api/chat`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ model: warmupModel, messages: [], keep_alive: "30m" }),
            signal: warmupSignal,
          }).catch(() => {});
        }
      }
    }

    return { url, wsUrl, allowLan, lanUrls, tailscaleUrls, magicLink, port: actualPort, token, connPath };
  }

  async function close() {
    clearInterval(heartbeatInterval);
    if (warmupAbort) {
      try { warmupAbort.abort(); } catch { /* ignore */ }
      warmupAbort = null;
    }
    for (const client of wss.clients) {
      try { client.close(1001, "Server shutting down"); } catch { /* ignore */ }
    }
    for (const client of geminiRelayWss.clients) {
      try { client.close(1001, "Server shutting down"); } catch { /* ignore */ }
    }
    await new Promise((resolve) => geminiRelayWss.close(() => resolve()));
    await new Promise((resolve) => wss.close(() => resolve()));
    await new Promise((resolve) => server.close(() => resolve()));
    try {
      const connPath = path.join(runtimeDir, "connection.json");
      if (fs.existsSync(connPath)) {
        const cur = JSON.parse(fs.readFileSync(connPath, "utf8"));
        if (!cur?.pid || cur.pid === process.pid) {
          fs.unlinkSync(connPath);
        }
      }
    } catch { /* ignore */ }
    memoryStore.close();
  }

  server.on("clientError", (_err, socket) => {
    if (socket && socket.writable && !socket.destroyed) {
      try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch { /* ignore */ }
    }
    try { socket?.destroy(); } catch { /* ignore */ }
  });

  return {
    server,
    wss,
    start,
    close,
    memoryStore,
    toolBridge,
    token,
  };
}

// Uruchomienie CLI / usługi systemd
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const isSocketNoise = (err) => {
    const code = String(err?.code || "");
    return code === "EPIPE" || code === "ECONNRESET" || code === "ERR_STREAM_WRITE_AFTER_END";
  };
  process.on("unhandledRejection", (reason) => {
    if (isSocketNoise(reason)) return;
    console.error("⚠ [Live Voice] nieobsłużone odrzucenie:", redactSecrets(reason?.message || String(reason)));
  });
  process.on("uncaughtException", (err) => {
    if (isSocketNoise(err)) return;
    console.error("⚠ [Live Voice] nieobsłużony wyjątek:", redactSecrets(err?.message || String(err)));
  });
  const cliLan = process.argv.includes("--lan");
  const srv = createLiveVoiceServer(cliLan ? { allowLan: true } : {});
  srv.start().then((info) => {
    console.log(`🎙 JARVIS Live Voice Engine aktywny: ${info.url} (WS: ${info.wsUrl})`);
    if (info.allowLan) {
      console.log(`📱 Tryb sieci lokalnej (Android APK / Wi-Fi / Tailscale) AKTYWNY — adresy LAN: ${info.lanUrls.join(", ") || "brak wykrytego interfejsu LAN"}`);
      console.log(`🔑 Token sesyjny zapisany bezpiecznie (0600) w: ${info.connPath}`);
    }
  }).catch((err) => {
    console.error("❌ Błąd startu JARVIS Live Voice:", redactSecrets(err?.message || err));
    process.exit(1);
  });
  const shutdown = () => {
    void srv.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
