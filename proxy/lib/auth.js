// === proxy/lib/auth.js — bezpieczeństwo, CORS, autoryzacja, SSRF i kryptografia licencji ===

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers":
    "content-type, authorization, x-api-key, x-goog-api-key, x-app-token, x-admin-token, x-voice-mode, anthropic-version, anthropic-dangerous-direct-browser-access",
  "Access-Control-Max-Age": "86400",
};

export function corsFor(req, env) {
  const allowRaw = String(env?.ALLOWED_ORIGINS || "").trim();
  if (!allowRaw || allowRaw === "*") return CORS;
  const allowed = allowRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const origin = String(req?.headers?.get?.("origin") || "").trim();
  if (origin && allowed.includes(origin)) {
    return { ...CORS, "Access-Control-Allow-Origin": origin, Vary: "Origin" };
  }
  return { ...CORS, "Access-Control-Allow-Origin": allowed[0] || "null", Vary: "Origin" };
}

export const json = (status, body, req = null, env = null) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...corsFor(req, env) } });

// Base64 dla UTF-8 (MIME-word) oraz base64url.
export const b64 = (s) => btoa(unescape(encodeURIComponent(String(s))));
export const b64url = (str) =>
  btoa(unescape(encodeURIComponent(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Usuń CR/LF z wartości trafiających do linii protokołu/nagłówków (anty-injection SMTP/MIME).
export const noCRLF = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();

// fetch z twardym limitem czasu — wiszący upstream nie blokuje invocation workera.
export const fetchT = (url, opts = {}, ms = 20000) => fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });

export function bearer(req) {
  return (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}

// Token aplikacji niepoprawny?
// - Spoza loopbacku (LAN/WAN wg cf-connecting-ip, x-forwarded-for, x-real-ip, host) -> ZAWSZE fail-closed (wymaga APP_TOKEN).
// - Loopback / mocki testowe bez nagłówków sieci -> zgodny wstecz, chyba że ustawiono REQUIRE_APP_TOKEN=1.
const truthy = (v) => v === "1" || v === "true" || v === true;
const isLoopbackIpOrHost = (raw) => {
  const clean = String(raw || "").trim().toLowerCase().split(",")[0].trim().replace(/^\[|\]$/g, "");
  if (!clean) return true;
  const hostOnly = clean.replace(/:\d+$/, "");
  return hostOnly === "127.0.0.1" || hostOnly === "localhost" || hostOnly === "::1" || hostOnly === "::ffff:127.0.0.1";
};
const isRemoteRequest = (req) => {
  const h = req?.headers;
  const getH = (k) => (typeof h?.get === "function" ? h.get(k) : h?.[k]) || "";
  const clientIp = getH("cf-connecting-ip") || getH("x-forwarded-for") || getH("x-real-ip");
  if (clientIp && !isLoopbackIpOrHost(clientIp)) return true;
  const hostHdr = getH("host");
  if (hostHdr && !isLoopbackIpOrHost(hostHdr)) return true;
  return false;
};
export const appTokenBad = (req, env = {}) => {
  const failClosed = truthy(env?.REQUIRE_APP_TOKEN) || isRemoteRequest(req);
  if (failClosed && !env?.APP_TOKEN) return true;
  if (!env?.APP_TOKEN) return false;
  return !timingSafeEqualStr(req.headers.get("x-app-token") || "", env.APP_TOKEN);
};

export const adminOk = (req, env) =>
  !!env.ADMIN_TOKEN && timingSafeEqualStr(req.headers.get("x-admin-token") || "", env.ADMIN_TOKEN);

// Opt-in allowlista /passthrough (CSV). Puste = zgodność wstecz (wciąż blokada metadanych chmury).
export const passthroughAllowed = (hostname, allowEnv) => {
  const list = String(allowEnv || "").split(",").map((s) => s.trim().toLowerCase().replace(/\.+$/, "")).filter(Boolean);
  if (!list.length) return true;
  const h = String(hostname || "").toLowerCase().replace(/\.+$/, "");
  return list.some((a) => h === a || h.endsWith(`.${a}`));
};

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

function extractIpv4FromIpv6(rawHost) {
  const w = parseIpv6Hextets(rawHost);
  if (!w) return null;
  const hexToIpv4 = (hi, lo) => `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  const z04 = w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0;
  // IPv4-mapped ::ffff:0:0/96
  if (z04 && w[5] === 0xffff) return hexToIpv4(w[6], w[7]);
  // IPv4-translated ::ffff:0:0:0/96
  if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0xffff && w[5] === 0) return hexToIpv4(w[6], w[7]);
  // IPv4-compatible ::/96 (z wyłączeniem :: oraz ::1)
  if (z04 && w[5] === 0 && (w[6] !== 0 || w[7] > 1)) return hexToIpv4(w[6], w[7]);
  // NAT64 64:ff9b::/96
  if (w[0] === 0x0064 && w[1] === 0xff9b && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0) return hexToIpv4(w[6], w[7]);
  return null;
}

function isPrivateIpv4Addr(ip) {
  const m = String(ip || "").match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  if (a === 0 || a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

// Blokada SSRF do metadanych chmury (AWS/GCP/Azure/Alibaba IMDS, w tym IPv6-mapped/NAT64 IPv4).
export function blocksCloudMetadata(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0].replace(/\.+$/, "");
    const mapped4 = extractIpv4FromIpv6(host);
    const v4 = mapped4 || host;
    const w = parseIpv6Hextets(host);
    const isEc2V6 = Boolean(w && w[0] === 0xfd00 && w[1] === 0x0ec2 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0 && w[6] === 0 && w[7] === 0x0254);
    return (
      host === "metadata.google.internal" ||
      host === "metadata.azure.com" ||
      v4 === "100.100.100.200" ||
      /^169\.254\./.test(v4) ||
      isEc2V6 ||
      host === "fd00:ec2::254"
    );
  } catch {
    return true;
  }
}

// Ściślejsza blokada SSRF dla endpointów pobierających publiczny URL (audyt/PageSpeed/SMTP).
export function isPrivateHost(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0].replace(/\.+$/, "");
    if (h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "::" || h === "0.0.0.0") return true;
    if (isPrivateIpv4Addr(h)) return true;
    const mapped4 = extractIpv4FromIpv6(h);
    if (mapped4 && (isPrivateIpv4Addr(mapped4) || mapped4 === "100.100.100.200")) return true;
    const w = parseIpv6Hextets(h);
    if (w) {
      if (w.every((x) => x === 0) || (w.slice(0, 7).every((x) => x === 0) && w[7] === 1)) return true;
      if ((w[0] & 0xffc0) === 0xfe80 || (w[0] & 0xfe00) === 0xfc00 || (w[0] & 0xff00) === 0xff00) return true;
    }
    return false;
  } catch {
    return true;
  }
}

// Zgrubny rate-limit per IP (gdy ustawiono RATE_LIMIT_PER_MIN i jest KV).
export async function rateLimited(req, env) {
  const lim = parseInt(env.RATE_LIMIT_PER_MIN || "0", 10);
  if (!lim || !env.JARVIS_KV) return false;
  try {
    const ip = req.headers.get("cf-connecting-ip") || "anon";
    const key = `rl:${ip}:${Math.floor(Date.now() / 60000)}`;
    const n = parseInt((await env.JARVIS_KV.get(key)) || "0", 10) + 1;
    await env.JARVIS_KV.put(key, String(n), { expirationTtl: 70 });
    return n > lim;
  } catch {
    return false;
  }
}

// ===== Kryptografia licencji (ECDSA P-256) =====
// Klucz publiczny MUSI być zgodny z src/lib/license.ts (PUBLIC_JWK).
export const LICENSE_PUBLIC_JWK = {
  kty: "EC",
  crv: "P-256",
  x: "cr_zxxKQMLPKsuGybJtd05h_z-m0H_xnhS7WiYtEmdU",
  y: "a1Xl4CHImK2EAIXg19PVIFuagNCa4PQ2zatk4gysxzg",
};

export function b64urlToBytesW(s) {
  const b64Str = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64Str);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

export function bytesToB64urlW(buf) {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const licPubKey = () =>
  crypto.subtle.importKey("jwk", LICENSE_PUBLIC_JWK, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);

export const licPrivKey = (env) =>
  env.LICENSE_PRIVATE_JWK
    ? crypto.subtle.importKey("jwk", JSON.parse(env.LICENSE_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
    : null;

export async function verifyToken(token) {
  try {
    const [data, sig] = String(token || "").trim().split(".");
    if (!data || !sig) return null;
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      await licPubKey(),
      b64urlToBytesW(sig),
      new TextEncoder().encode(data),
    );
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(b64urlToBytesW(data)));
    if (p.exp && Date.now() > p.exp) return null;
    return p;
  } catch {
    return null;
  }
}

export async function signToken(payload, priv) {
  const data = bytesToB64urlW(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, new TextEncoder().encode(data));
  return data + "." + bytesToB64urlW(sig);
}
