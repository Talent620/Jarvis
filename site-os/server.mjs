import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, "public");
const dataDir = process.env.SITE_OS_DATA_DIR ? path.resolve(process.env.SITE_OS_DATA_DIR) : path.join(rootDir, "data");
const uploadsDir = path.join(dataDir, "uploads");
const runtimeDir = process.env.SITE_OS_RUNTIME_DIR ? path.resolve(process.env.SITE_OS_RUNTIME_DIR) : path.join(rootDir, ".runtime");
const toolsDir = process.env.SITE_OS_TOOLS_DIR ? path.resolve(process.env.SITE_OS_TOOLS_DIR) : path.join(rootDir, ".tools");
const projectsFile = path.join(dataDir, "projects.json");
const commandsFile = path.join(dataDir, "commands.json");
const leadsFile = path.join(dataDir, "leads.json");
const runtimeFile = path.join(runtimeDir, "connection.json");
const host = process.env.SITE_OS_HOST || "127.0.0.1";
const port = Number(process.env.SITE_OS_PORT || 3210);
const version = "2.0.0";
const localUrl = "http://" + (host === "0.0.0.0" ? "127.0.0.1" : host) + ":" + port;
const maxBodyBytes = 8 * 1024 * 1024;
const MAX_SSE_CLIENTS = Math.max(1, Number(process.env.SITE_OS_MAX_SSE_CLIENTS || 16));

let tunnelProcess = null;
let tunnelUrl = "";
let tunnelError = "";
let tunnelStarting = null;
let pairQueue = Promise.resolve();
const leadRate = new Map();
const pairFailures = new Map();
const sseClients = new Map();

function pruneDeadSseClients() {
  for (const [client, cleanup] of sseClients.entries()) {
    if (client.destroyed || client.writableEnded) {
      cleanup();
    }
  }
}

function broadcastEvent(eventName, payload = {}) {
  pruneDeadSseClients();
  const frame = `event: ${eventName}\ndata: ${JSON.stringify({ ...payload, at: Date.now() })}\n\n`;
  for (const [client, cleanup] of sseClients.entries()) {
    try {
      client.write(frame);
    } catch {
      cleanup();
    }
  }
}

/**
 * Twarda weryfikacja binarnych nagłówków Magic Bytes (DNA ImPULS):
 * akceptuje wyłącznie prawdziwe PNG, JPEG i WebP; blokuje surowe SVG/HTML (ochrona przed Stored XSS).
 */
function verifyImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { mime: "image/png", ext: ".png" };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: ".jpg" };
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return { mime: "image/webp", ext: ".webp" };
  }
  return null;
}

async function connectToRunningInstance() {
  const healthResponse = await fetch(localUrl + "/api/health", {
    signal: AbortSignal.timeout(3000)
  });
  const health = await healthResponse.json();
  if (!healthResponse.ok || health?.ok !== true || health?.name !== runtime.name) {
    throw new Error("Port jest zajęty przez inną aplikację.");
  }

  if (process.argv.includes("--tunnel")) {
    const sessionResponse = await fetch(localUrl + "/api/session", {
      headers: { "X-SiteOS-Client": "cli" },
      signal: AbortSignal.timeout(3000)
    });
    const session = await sessionResponse.json();
    if (!sessionResponse.ok || !session?.token) {
      throw new Error("Nie udało się pobrać lokalnej sesji Site OS.");
    }
    const tunnelResponse = await fetch(localUrl + "/api/tunnel/start", {
      method: "POST",
      headers: { "X-Jarvis-Token": session.token },
      signal: AbortSignal.timeout(5000)
    });
    if (!tunnelResponse.ok) {
      throw new Error("Nie udało się uruchomić tunelu w działającym Site OS.");
    }
  }

  console.log("");
  console.log("JARVIS Site OS już działa.");
  console.log("Edytor: " + localUrl);
  if (process.argv.includes("--tunnel")) console.log("Tunel jest uruchamiany w działającej instancji.");
}

function starterHtml() {
  return `<!doctype html>
<html lang="pl" data-theme="classic">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Pracownia ImPULS — Editorial Boutique Studio</title>
  <meta name="description" content="Projektujemy systemy cyfrowe, wydawnictwa i doświadczenia marek, w których rzemiosło spotyka mierzalny wzrost.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root{--ink:#102332;--paper:#f5f1e8;--surface:#fffdf9;--green:#256c52;--coral:#b86b3d;--line:rgba(16,35,50,.14);--serif:"Fraunces",Georgia,serif;--sans:"Plus Jakarta Sans",system-ui,sans-serif;--mono:"JetBrains Mono",monospace}
    html[data-theme="night"]{--ink:#edf2f7;--paper:#0b131d;--surface:#121f2e;--green:#4cc39a;--coral:#d88b5a;--line:rgba(237,242,247,.15)}
    *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;overflow-x:hidden;background:var(--paper);color:var(--ink);font:16px/1.6 var(--sans)}
    .num-tab{font-family:var(--mono);font-variant-numeric:tabular-nums}
    nav{min-height:68px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 6vw;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--paper) 90%,transparent);backdrop-filter:blur(10px);position:sticky;top:0;z-index:10}
    nav strong{font:700 17px var(--serif);letter-spacing:.02em}nav .nav-links{display:flex;align-items:center;gap:22px}nav a{color:inherit;text-decoration:none;font-size:14px;font-weight:500}
    .theme-btn{border:1px solid var(--line);background:var(--surface);color:var(--ink);padding:6px 12px;font:600 12px var(--mono);cursor:pointer}
    .hero{min-height:72vh;display:grid;grid-template-columns:1.1fr .9fr;align-items:center;gap:4vw;padding:6vw}
    .eyebrow{text-transform:uppercase;font:600 11px var(--mono);letter-spacing:.12em;color:var(--coral)}
    h1{font:600 clamp(40px,6vw,78px)/1.02 var(--serif);margin:16px 0 22px;letter-spacing:-.02em}
    .lead{font-size:19px;max-width:560px;opacity:.84}.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}
    .button{display:inline-flex;align-items:center;min-height:46px;padding:0 22px;background:var(--ink);color:var(--paper);text-decoration:none;font-weight:600;font-size:14px}
    .button.alt{background:transparent;color:var(--ink);border:1px solid var(--ink)}
    .folio{background:var(--surface);border:1px solid var(--line);padding:32px;position:relative;box-shadow:0 20px 50px rgba(16,35,50,.07)}
    .folio svg{width:100%;height:auto;display:block}
    .proof{display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
    .proof article{padding:34px 6vw;border-right:1px solid var(--line)}.proof article:last-child{border:0}.proof b{display:block;font:600 36px var(--serif)}
    @media(max-width:780px){nav .nav-links a{display:none}.hero{grid-template-columns:1fr;padding:44px 24px}.proof{grid-template-columns:1fr}.proof article{border-right:0;border-bottom:1px solid var(--line)}}
    @media(max-height:520px){nav{min-height:48px}.hero{min-height:auto;padding:28px 24px}}
    @media print{nav,.actions,.theme-btn{display:none!important}body{background:#fff;color:#000}}
  </style>
</head>
<body>
  <nav data-siteos-label="Nawigacja">
    <strong>PRACOWNIA IMPULS</strong>
    <div class="nav-links">
      <a href="#oferta">Metoda</a>
      <a href="#kontakt">Rozmowa</a>
      <button type="button" class="theme-btn" onclick="document.documentElement.dataset.theme=document.documentElement.dataset.theme==='night'?'classic':'night'">MOTYW ◐</button>
    </div>
  </nav>
  <main>
    <section class="hero" data-siteos-label="Hero Editorial">
      <div class="hero-copy">
        <span class="eyebrow">wydawnictwo cyfrowe · architektura marki · systemy B2B</span>
        <h1>Spokojna precyzja, która sprzedaje bez krzyku.</h1>
        <p class="lead">Łączymy redakcyjną dyscyplinę, interaktywne narzędzia decyzyjne i inżynierię konwersji w jedną autorską witrynę.</p>
        <div class="actions"><a class="button" href="#kontakt">Otwórz teczkę projektu</a><a class="button alt" href="#oferta">Zobacz architekturę</a></div>
      </div>
      <div class="folio" data-siteos-label="Okładka introligatorska SVG">
        <svg viewBox="0 0 420 320" role="img" aria-label="Geometryczna ilustracja introligatorska Pracowni">
          <rect x="8" y="8" width="404" height="304" fill="none" stroke="currentColor" stroke-opacity="0.22"/>
          <line x1="8" y1="64" x2="412" y2="64" stroke="currentColor" stroke-opacity="0.16"/>
          <circle cx="210" cy="184" r="82" fill="none" stroke="#b86b3d" stroke-width="1.6"/>
          <circle cx="210" cy="184" r="46" fill="none" stroke="currentColor" stroke-dasharray="4 4" stroke-opacity="0.45"/>
          <path d="M128 184 H292 M210 102 V266" stroke="currentColor" stroke-opacity="0.25"/>
          <text x="24" y="42" font-family="monospace" font-size="11" fill="currentColor" opacity="0.7">FOLIO NR 01 · ARCHITEKTURA DECYZJI</text>
          <text x="24" y="294" font-family="monospace" font-size="10" fill="#b86b3d">QUIET LUXURY · TABULAR PRECISION</text>
        </svg>
      </div>
    </section>
    <section class="proof" id="oferta" data-siteos-label="Dowody liczbowe">
      <article><b class="num-tab">42</b><p>wdrożone ekosystemy marek</p></article>
      <article><b class="num-tab">+34%</b><p>wzrost kwalifikowanych zapytań</p></article>
      <article><b class="num-tab">99/100</b><p>wynik jakości i czytelności mobilnej</p></article>
    </section>
  </main>
</body>
</html>`;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value, mode = undefined) {
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`;
  await writeFile(temp, JSON.stringify(value, null, 2), mode ? { encoding: "utf8", mode } : "utf8");
  if (mode && process.platform !== "win32") {
    await chmod(temp, mode).catch(() => {});
  }
  await rename(temp, file);
}

const fileLocks = new Map();
function withFileLock(file, fn) {
  const prev = fileLocks.get(file) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  fileLocks.set(
    file,
    next.finally(() => {
      if (fileLocks.get(file) === next) fileLocks.delete(file);
    }),
  );
  return next;
}

async function ensureState() {
  await mkdir(dataDir, { recursive: true });
  await mkdir(uploadsDir, { recursive: true });
  await mkdir(runtimeDir, { recursive: true });
  const existingProjects = await readJson(projectsFile, []);
  if (!Array.isArray(existingProjects) || existingProjects.length === 0) {
    const now = Date.now();
    await writeJson(projectsFile, [{
      id: randomUUID(),
      name: "Pracownia ImPULS",
      html: starterHtml(),
      brief: { source: "starter", archetype: "boutique" },
      createdAt: now,
      updatedAt: now,
      versions: []
    }]);
  }
  const previous = await readJson(runtimeFile, {});
  return {
    name: "JARVIS Site OS",
    version,
    localUrl,
    token: typeof previous.token === "string" && previous.token.length > 20
      ? previous.token
      : randomBytes(32).toString("hex"),
    pairingCode: String(randomInt(100000, 999999)),
    startedAt: new Date().toISOString(),
    tunnelUrl: "",
    lastJarvisSeen: Number(previous.lastJarvisSeen || 0)
  };
}

const runtime = await ensureState();

const PROXY_HEADERS = [
  "cf-connecting-ip",
  "cf-ray",
  "cf-visitor",
  "cf-ipcountry",
  "cdn-loop",
  "x-forwarded-for",
  "forwarded",
  "x-real-ip",
  "true-client-ip",
  "x-forwarded-host",
  "x-forwarded-proto",
  "via"
];

function isProxiedOrTunnelRequest(req) {
  for (const h of PROXY_HEADERS) {
    const val = req.headers[h];
    if (typeof val === "string" ? val.trim().length > 0 : Array.isArray(val) && val.length > 0) {
      return true;
    }
  }
  return false;
}

function normalizeRemoteIp(raw) {
  let ip = String(raw || "").trim();
  if (ip.toLowerCase().startsWith("::ffff:")) ip = ip.slice(7);
  const zoneIdx = ip.indexOf("%");
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);
  return ip;
}

function parseIpv4Octets(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return octets.every((n) => n >= 0 && n <= 255) ? octets : null;
}

function isLoopbackIp(ip) {
  if (ip === "::1") return true;
  const oct = parseIpv4Octets(ip);
  return Boolean(oct && oct[0] === 127);
}

/**
 * Ścisłe rozpoznawanie prywatnych adresów sieci lokalnej (RFC1918 IPv4: 10/8, 172.16/12, 192.168/16
 * oraz lokalne IPv6 ULA fc00::/7 i link-local fe80::/10). Wyklucza loopback, CGNAT 100.64/10 i publiczne IP.
 */
function isPrivateLanIp(ip) {
  const oct = parseIpv4Octets(ip);
  if (oct) {
    const [a, b] = oct;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  return /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe[89ab][0-9a-f]:/i.test(ip);
}

function isDirectLoopback(req) {
  if (isProxiedOrTunnelRequest(req)) return false;
  return isLoopbackIp(normalizeRemoteIp(req.socket?.remoteAddress));
}

function isDirectLanRequest(req) {
  if (isProxiedOrTunnelRequest(req)) return false;
  return isPrivateLanIp(normalizeRemoteIp(req.socket?.remoteAddress));
}

function isTrustedAppOrigin(origin) {
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin) ||
    /^(capacitor|ionic):\/\/localhost$/i.test(origin)
  );
}

function isLoopbackHostHeader(hostHdr) {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(hostHdr || "").trim());
}

/**
 * Wielowarstwowa ochrona GET /api/session (P1):
 * blokuje nieprzezroczysty Origin: null (np. z piaskownicy /p/:id), żądania cross-origin,
 * podzasoby bez nagłówka niestandardowego (<script>, <iframe>, no-cors), DNS rebinding
 * oraz jakikolwiek dostęp spoza bezpośredniego loopbacka (w tym z LAN i tunelu).
 */
function isTrustedSessionRequest(req) {
  if (!isDirectLoopback(req)) return false;
  if (!isLoopbackHostHeader(req.headers.host)) return false;

  const clientKind = String(req.headers["x-siteos-client"] || "").trim().toLowerCase();
  if (!["studio", "jarvis", "cli"].includes(clientKind)) return false;

  const origin = String(req.headers.origin || "").trim();
  if (origin) {
    if (origin.toLowerCase() === "null" || !isTrustedAppOrigin(origin)) return false;
  }

  const referer = String(req.headers.referer || "").trim();
  if (referer) {
    try {
      const refUrl = new URL(referer);
      if (!isTrustedAppOrigin(refUrl.origin) || /^\/p(\/|$)/i.test(refUrl.pathname)) return false;
    } catch {
      return false;
    }
  }

  const secSite = String(req.headers["sec-fetch-site"] || "").trim().toLowerCase();
  const secMode = String(req.headers["sec-fetch-mode"] || "").trim().toLowerCase();
  const secDest = String(req.headers["sec-fetch-dest"] || "").trim().toLowerCase();
  if (secMode && secMode !== "cors" && secMode !== "same-origin") return false;
  if (secDest && secDest !== "empty") return false;
  if (secSite) {
    if (secSite === "same-origin") {
      // Zaufany panel Site OS (ścieżka /p/ odrzucona powyżej przez Referer oraz CSP sandbox -> Origin: null).
    } else if ((secSite === "same-site" || secSite === "cross-site") && origin && isTrustedAppOrigin(origin)) {
      // Zaufana lokalna aplikacja JARVIS (np. http://localhost:5173 -> http://127.0.0.1:3210).
    } else {
      return false;
    }
  }

  return true;
}

function safeSecretEqual(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string") return false;
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function corsHeaders(req, pathname = "") {
  const origin = String(req.headers.origin || "").trim();
  const isPublicLeadEndpoint =
    (req.method === "POST" || req.method === "OPTIONS") && /^\/api\/leads\/[a-f0-9-]+$/i.test(pathname);
  const allowed = !origin
    || isTrustedAppOrigin(origin)
    || (isPublicLeadEndpoint && (origin === "null" || /^https?:\/\//i.test(origin)));
  return {
    ...(allowed && origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Jarvis-Token, X-SiteOS-Client",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin"
  };
}

function send(req, res, status, body, extra = {}, pathname = "") {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...corsHeaders(req, pathname),
    "Content-Type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extra
  });
  res.end(payload);
}

function bearer(req) {
  const auth = req.headers.authorization || "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : String(req.headers["x-jarvis-token"] || "").trim();
}

function authorized(req, urlObj = null) {
  const canUseEventQueryToken =
    urlObj &&
    urlObj.pathname === "/api/events" &&
    (isDirectLoopback(req) || isDirectLanRequest(req));
  const tok = bearer(req) || (canUseEventQueryToken ? String(urlObj.searchParams.get("token") || "").trim() : "");
  return safeSecretEqual(tok, runtime.token);
}

async function bodyRaw(req, limitBytes = maxBodyBytes) {
  const declaredSize = Number(req.headers["content-length"] || 0);
  if (declaredSize > limitBytes) {
    const error = new Error("Projekt lub plik jest zbyt duży.");
    error.statusCode = 413;
    throw error;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) {
      const error = new Error("Projekt lub plik jest zbyt duży.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function bodyJson(req) {
  const buf = await bodyRaw(req, maxBodyBytes);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    const error = new Error("Dane żądania mają nieprawidłowy format.");
    error.statusCode = 400;
    throw error;
  }
}

async function projects() {
  const value = await readJson(projectsFile, []);
  return Array.isArray(value) ? value : [];
}

async function saveProjects(value) {
  await writeJson(projectsFile, value.slice(0, 200));
}

function pruneRateMap(map, now, windowMs) {
  if (map.size < 256) return;
  for (const [k, arr] of map.entries()) {
    const fresh = arr.filter((at) => now - at < windowMs);
    if (fresh.length === 0) map.delete(k);
    else map.set(k, fresh);
  }
}

function clientIpKey(req) {
  const socketIp = normalizeRemoteIp(req.socket?.remoteAddress) || "local";
  // Ufaj nagłówkom Cloudflare wyłącznie wtedy, gdy gniazdo pochodzi z lokalnego demona cloudflared.
  if (isLoopbackIp(socketIp) && tunnelProcess && !tunnelProcess.killed) {
    const cfIp = String(req.headers["cf-connecting-ip"] || "").split(",")[0].trim();
    if (cfIp) return `cf:${cfIp}`;
  }
  return socketIp;
}

function allowLead(req) {
  const key = clientIpKey(req);
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  pruneRateMap(leadRate, now, windowMs);
  const recent = (leadRate.get(key) || []).filter((at) => now - at < windowMs);
  if (recent.length >= 8) return false;
  recent.push(now);
  leadRate.set(key, recent);
  return true;
}

function allowPairAttempt(req) {
  const key = clientIpKey(req);
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  pruneRateMap(pairFailures, now, windowMs);
  const recent = (pairFailures.get(key) || []).filter((at) => now - at < windowMs);
  pairFailures.set(key, recent);
  return recent.length < 5;
}

function recordPairFailure(req) {
  const key = clientIpKey(req);
  const now = Date.now();
  const recent = (pairFailures.get(key) || []).filter((at) => now - at < 10 * 60 * 1000);
  recent.push(now);
  pairFailures.set(key, recent);
  if (recent.length >= 5) {
    // Rotacja kodu po serii błędnych prób — ochrona przed brute-force
    runtime.pairingCode = String(randomInt(100000, 999999));
    updateRuntime().catch(() => {});
  }
}

function cleanLeadValue(value, limit) {
  return String(value || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, limit);
}

function captureScript(projectId) {
  return `<script>(function(){document.addEventListener("submit",async function(event){var form=event.target.closest&&event.target.closest("[data-siteos-form]");if(!form)return;event.preventDefault();var status=form.querySelector(".siteos-form__status");var button=form.querySelector("[type=submit]");if(button)button.disabled=true;if(status)status.textContent="Wysyłanie…";try{var data=Object.fromEntries(new FormData(form).entries());var response=await fetch("/api/leads/${projectId}",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});var result=await response.json();if(!response.ok)throw new Error(result.error||"Nie udało się wysłać formularza.");form.reset();if(status)status.textContent="Dziękujemy. Wiadomość została wysłana."}catch(error){if(status)status.textContent=error.message||"Spróbuj ponownie za chwilę."}finally{if(button)button.disabled=false}},true)})();</script>`;
}

function withCapture(html, projectId) {
  const script = captureScript(projectId);
  return /<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>/i, script + "</body>") : html + script;
}

function sanitizeProjectId(rawId) {
  if (typeof rawId !== "string") return "";
  const trimmed = rawId.trim().toLowerCase();
  if (/^[a-f0-9-]{4,80}$/.test(trimmed)) return trimmed;
  return "";
}

function cleanProject(input, existing) {
  const now = Date.now();
  const html = typeof input.html === "string" ? input.html : existing?.html || starterHtml();
  const versions = Array.isArray(existing?.versions) ? [...existing.versions] : [];
  if (existing?.html && existing.html !== html) {
    versions.unshift({
      at: now,
      label: typeof input.versionLabel === "string" ? input.versionLabel.slice(0, 80) : "Zapisana migawka",
      html: existing.html
    });
    versions.length = Math.min(20, versions.length);
    while (versions.length > 1 && versions.reduce((sum, item) => sum + item.html.length, 0) > 8 * 1024 * 1024) versions.pop();
  }
  return {
    id: existing?.id || sanitizeProjectId(input.id) || randomUUID(),
    jarvisProjectId: (typeof input.jarvisProjectId === "string" && input.jarvisProjectId) || existing?.jarvisProjectId || null,
    name: String(input.name || existing?.name || "Nowy projekt").slice(0, 120),
    html,
    brief: input.brief ?? existing?.brief ?? null,
    lead: input.lead ?? existing?.lead ?? null,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    versions
  };
}

async function updateRuntime() {
  await writeJson(runtimeFile, { ...runtime, tunnelUrl }, 0o600);
}

async function ensureCloudflared() {
  if (process.env.CLOUDFLARED_PATH) return process.env.CLOUDFLARED_PATH;
  if (process.platform !== "win32") {
    try {
      const sysBin = execFileSync("which", ["cloudflared"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (sysBin) return sysBin;
    } catch {
      /* brak systemowego cloudflared — pobierz oficjalną binarkę dla Linuxa */
    }
  }

  const isWin = process.platform === "win32";
  const isLinux = process.platform === "linux";
  if (!isWin && !isLinux) return "cloudflared";

  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  const binName = isWin ? "cloudflared.exe" : `cloudflared-linux-${arch}`;
  const executable = path.join(toolsDir, binName);
  if (existsSync(executable)) return executable;

  await mkdir(toolsDir, { recursive: true });
  const temp = executable + ".download";
  const assetName = isWin ? "cloudflared-windows-amd64.exe" : `cloudflared-linux-${arch}`;
  const source = "https://github.com/cloudflare/cloudflared/releases/latest/download/" + assetName;
  console.log("Pobieram oficjalny Cloudflare Tunnel (" + assetName + ")…");
  const response = await fetch(source, { redirect: "follow" });
  if (!response.ok) throw new Error("Nie udało się pobrać Cloudflare Tunnel (HTTP " + response.status + ").");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 5_000_000) throw new Error("Pobrany plik Cloudflare Tunnel jest nieprawidłowy.");
  await writeFile(temp, bytes);
  if (!isWin) await chmod(temp, 0o755);
  await rename(temp, executable);
  console.log("Cloudflare Tunnel jest gotowy.");
  return executable;
}

async function startTunnel() {
  if (tunnelProcess && !tunnelProcess.killed) return;
  if (tunnelStarting) return tunnelStarting;

  tunnelStarting = (async () => {
    tunnelError = "";
    try {
      const executable = await ensureCloudflared();
      tunnelProcess = spawn(executable, ["tunnel", "--url", localUrl, "--no-autoupdate"], {
        cwd: rootDir,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
      const inspect = async (chunk) => {
        const match = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (match) {
          tunnelUrl = match[0];
          await updateRuntime();
          console.log("Publiczny podgląd: " + tunnelUrl);
        }
      };
      tunnelProcess.stdout.on("data", inspect);
      tunnelProcess.stderr.on("data", inspect);
      tunnelProcess.on("error", (error) => {
        tunnelUrl = "";
        tunnelError = error.message;
        updateRuntime().catch(() => {});
        console.error("Nie udało się uruchomić tunelu: " + error.message);
      });
      tunnelProcess.on("exit", () => {
        tunnelProcess = null;
        tunnelUrl = "";
        updateRuntime().catch(() => {});
      });
    } catch (error) {
      tunnelProcess = null;
      tunnelUrl = "";
      tunnelError = error instanceof Error ? error.message : String(error);
      await updateRuntime();
      throw error;
    } finally {
      tunnelStarting = null;
    }
  })();

  return tunnelStarting;
}
function stopTunnel() {
  if (tunnelProcess && !tunnelProcess.killed) tunnelProcess.kill();
  tunnelProcess = null;
  tunnelUrl = "";
  return updateRuntime();
}

async function serveStatic(req, res, pathname) {
  let relative = "index.html";
  if (pathname !== "/") {
    try {
      relative = decodeURIComponent(pathname.slice(1));
    } catch {
      const err = new Error("Nieprawidłowe kodowanie ścieżki URL.");
      err.statusCode = 400;
      throw err;
    }
  }
  const pubRoot = path.resolve(publicDir);
  const target = path.resolve(pubRoot, relative);
  if ((target !== pubRoot && !target.startsWith(pubRoot + path.sep)) || !existsSync(target)) return false;
  const ext = path.extname(target).toLowerCase();
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml"
  }[ext] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": mime,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    ...(ext === ".html" ? { "Content-Security-Policy": "frame-ancestors 'none'" } : {})
  });
  res.end(await readFile(target));
  return true;
}

const server = http.createServer(async (req, res) => {
  let pathname = "/";
  try {
    let url;
    try {
      url = new URL(req.url || "/", localUrl);
    } catch {
      const err = new Error("Nieprawidłowy adres URL żądania.");
      err.statusCode = 400;
      throw err;
    }
    pathname = url.pathname;
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders(req, pathname));
      return res.end();
    }

    const allowedPublicRoute =
      (req.method === "GET" && /^\/p\/[a-f0-9-]+$/i.test(pathname)) ||
      (req.method === "GET" && /^\/api\/uploads\/public\/[a-z0-9._-]+$/i.test(pathname)) ||
      (req.method === "POST" && /^\/api\/leads\/[a-f0-9-]+$/i.test(pathname));

    const allowedPairedLanApiRoute =
      pathname === "/api/events" ||
      pathname === "/api/projects" ||
      pathname === "/api/public/projects" ||
      /^\/api\/(?:public\/)?projects\/[a-f0-9-]+$/i.test(pathname) ||
      pathname === "/api/commands" ||
      pathname === "/api/public/commands" ||
      /^\/api\/public\/commands\/[a-f0-9-]+$/i.test(pathname) ||
      pathname === "/api/uploads" ||
      (req.method === "GET" && /^\/api\/leads\/[a-f0-9-]+$/i.test(pathname));

    // P0-2 / F-05 ROZDZIAŁ STREF ZAUFANIA (Loopback vs Prywatny LAN RFC1918 vs Proxy/Tunel):
    // 1. Proxy / Cloudflare Tunnel / publiczne IP: wyłącznie podgląd klienta (/p/:id), publiczne grafiki i formularz leadowy.
    // 2. Prywatny LAN RFC1918 (np. parowanie telefonu przez Wi-Fi przy SITE_OS_HOST=0.0.0.0):
    //    dodatkowo /api/health, /api/pair (z kodem i rate-limitem) oraz API sparowanego klienta z ważnym tokenem Bearer.
    //    Panel edytora (/), sesja lokalna (/api/session) oraz sterowanie tunelem (/api/tunnel*) są ZAWSZE zablokowane (403) poza loopbackiem.
    if (!isDirectLoopback(req)) {
      if (isDirectLanRequest(req)) {
        const allowedOnLan =
          allowedPublicRoute ||
          (req.method === "GET" && pathname === "/api/health") ||
          (req.method === "POST" && pathname === "/api/pair") ||
          allowedPairedLanApiRoute;
        if (!allowedOnLan) {
          return send(req, res, 403, { ok: false, error: "Panel edytora, sesja lokalna i sterowanie tunelem są dostępne wyłącznie na tym samym urządzeniu." }, {}, pathname);
        }
      } else if (!allowedPublicRoute) {
        return send(req, res, 403, { ok: false, error: "Edytor i API administracyjne są dostępne wyłącznie lokalnie." }, {}, pathname);
      }
    }

    if (req.method === "GET" && pathname === "/api/health") {
      const fullDetails = isDirectLoopback(req) || authorized(req);
      return send(req, res, 200, {
        ok: true,
        name: runtime.name,
        version,
        ...(fullDetails ? { localUrl, tunnelUrl, tunnelError } : {}),
        pairingRequired: true
      }, {}, pathname);
    }

    if (req.method === "GET" && pathname === "/api/session") {
      if (!isTrustedSessionRequest(req)) {
        return send(req, res, 403, { ok: false, error: "Dostęp do sesji lokalnej został odrzucony." }, {}, pathname);
      }
      return send(req, res, 200, { ok: true, token: runtime.token, pairingCode: runtime.pairingCode }, {}, pathname);
    }

    if (req.method === "POST" && pathname === "/api/pair") {
      if (!allowPairAttempt(req)) {
        return send(req, res, 429, { ok: false, error: "Za dużo nieudanych prób parowania. Odczekaj 10 minut." }, {}, pathname);
      }
      const input = await bodyJson(req);
      const outcome = await (pairQueue = pairQueue.catch(() => {}).then(async () => {
        if (!allowPairAttempt(req)) {
          return { status: 429, body: { ok: false, error: "Za dużo nieudanych prób parowania. Odczekaj 10 minut." } };
        }
        const candidate = String(input.code || "").trim();
        if (!safeSecretEqual(candidate, runtime.pairingCode)) {
          recordPairFailure(req);
          return { status: 401, body: { ok: false, error: "Nieprawidłowy kod parowania." } };
        }
        runtime.pairingCode = String(randomInt(100000, 999999));
        await updateRuntime();
        const rawHost = String(req.headers.host || "").trim();
        const resolvedUrl =
          host === "0.0.0.0" && /^[a-z0-9.\-[\]:]+$/i.test(rawHost) && !rawHost.startsWith("0.0.0.0")
            ? "http://" + rawHost
            : localUrl;
        return { status: 200, body: { ok: true, token: runtime.token, url: resolvedUrl, version } };
      }));
      return send(req, res, outcome.status, outcome.body, {}, pathname);
    }

    const publicUploadMatch = pathname.match(/^\/api\/uploads\/public\/([a-z0-9._-]+)$/i);
    if (req.method === "GET" && publicUploadMatch) {
      const upRoot = path.resolve(uploadsDir);
      const target = path.resolve(upRoot, publicUploadMatch[1]);
      if (!target.startsWith(upRoot + path.sep) || !existsSync(target)) {
        return send(req, res, 404, { ok: false, error: "Nie znaleziono grafiki." }, {}, pathname);
      }
      const bytes = await readFile(target);
      const magic = verifyImageMagicBytes(bytes);
      if (!magic) return send(req, res, 415, { ok: false, error: "Nieprawidłowy format pliku." }, {}, pathname);
      res.writeHead(200, {
        "Content-Type": magic.mime,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff"
      });
      return res.end(bytes);
    }

    const previewMatch = pathname.match(/^\/p\/([a-f0-9-]+)$/i);
    if (req.method === "GET" && previewMatch) {
      const project = (await projects()).find((item) => item.id === previewMatch[1]);
      if (!project) return send(req, res, 404, "Nie znaleziono projektu.", {}, pathname);
      // P1-A IZOLACJA PODGLĄDU: piaskownica CSP bez allow-same-origin nadaje stronie nieprzezroczysty
      // origin "null" — skrypty i formularze witryny działają, ale nie mają dostępu do /api/session ani storage panelu.
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-modals allow-popups; frame-ancestors *",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff"
      });
      return res.end(withCapture(project.html, project.id));
    }

    const publicLeadMatch = pathname.match(/^\/api\/leads\/([a-f0-9-]+)$/i);
    if (req.method === "POST" && publicLeadMatch) {
      if (!allowLead(req)) return send(req, res, 429, { ok: false, error: "Za dużo prób. Spróbuj ponownie za kilka minut." }, {}, pathname);
      const projectExists = (await projects()).some((item) => item.id === publicLeadMatch[1]);
      if (!projectExists) return send(req, res, 404, { ok: false, error: "Nie znaleziono projektu." }, {}, pathname);
      const input = await bodyJson(req);
      if (cleanLeadValue(input.website, 200)) return send(req, res, 202, { ok: true }, {}, pathname);
      const lead = {
        id: randomUUID(),
        projectId: publicLeadMatch[1],
        name: cleanLeadValue(input.name, 160),
        email: cleanLeadValue(input.email, 240),
        phone: cleanLeadValue(input.phone, 80),
        message: cleanLeadValue(input.message, 4000),
        createdAt: Date.now()
      };
      if (!lead.name || !/^\S+@\S+\.\S+$/.test(lead.email) || !lead.message) {
        return send(req, res, 400, { ok: false, error: "Uzupełnij imię, poprawny e-mail i wiadomość." }, {}, pathname);
      }
      await withFileLock(leadsFile, async () => {
        const list = await readJson(leadsFile, []);
        await writeJson(leadsFile, [lead, ...(Array.isArray(list) ? list : [])].slice(0, 2000));
      });
      broadcastEvent("lead-created", { projectId: lead.projectId, leadId: lead.id });
      return send(req, res, 201, { ok: true, id: lead.id }, {}, pathname);
    }

    if (pathname.startsWith("/api/") && !authorized(req, url)) {
      return send(req, res, 401, { ok: false, error: "Brak autoryzacji Site OS." }, {}, pathname);
    }

    // F-03 Strumień SSE czasu rzeczywistego z twardym limitem MAX_SSE_CLIENTS i bezwyciekowym sprzątaniem
    if (req.method === "GET" && pathname === "/api/events") {
      pruneDeadSseClients();
      if (sseClients.size >= MAX_SSE_CLIENTS) {
        return send(
          req,
          res,
          429,
          { ok: false, error: "Przekroczono limit aktywnych połączeń SSE (" + MAX_SSE_CLIENTS + ")." },
          { "Retry-After": "5" },
          pathname
        );
      }
      res.writeHead(200, {
        ...corsHeaders(req, pathname),
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive"
      });
      let cleaned = false;
      let keepAlive = null;
      const cleanupSse = () => {
        if (cleaned) return;
        cleaned = true;
        if (keepAlive) clearInterval(keepAlive);
        sseClients.delete(res);
      };
      keepAlive = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          cleanupSse();
          return;
        }
        try { res.write(": ping\n\n"); } catch { cleanupSse(); }
      }, 20000);
      keepAlive.unref?.();
      sseClients.set(res, cleanupSse);
      req.once("close", cleanupSse);
      res.once("close", cleanupSse);
      res.once("error", cleanupSse);
      res.write(`event: connected\ndata: ${JSON.stringify({ version, at: Date.now() })}\n\n`);
      return;
    }

    // Bezpieczny magazyn grafik z weryfikacją binarnych Magic Bytes (blokuje SVG XSS)
    if (req.method === "POST" && pathname === "/api/uploads") {
      const raw = await bodyRaw(req, 5 * 1024 * 1024);
      let bytes = raw;
      const ctype = String(req.headers["content-type"] || "");
      if (ctype.includes("application/json")) {
        let parsed;
        try { parsed = JSON.parse(raw.toString("utf8")); } catch { return send(req, res, 400, { ok: false, error: "Nieprawidłowy JSON uploadu." }, {}, pathname); }
        const dataUrl = String(parsed.dataUrl || "");
        const base64Match = dataUrl.match(/^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/=\s]+)$/i);
        if (!base64Match) return send(req, res, 415, { ok: false, error: "Dozwolone są wyłącznie obrazy PNG, JPEG i WebP." }, {}, pathname);
        bytes = Buffer.from(base64Match[1], "base64");
      }
      const magic = verifyImageMagicBytes(bytes);
      if (!magic) {
        return send(req, res, 415, { ok: false, error: "Odrzucono plik: nieprawidłowe Magic Bytes (wymagane PNG, JPEG lub WebP; SVG zablokowane)." }, {}, pathname);
      }
      const filename = `${Date.now()}-${randomBytes(6).toString("hex")}${magic.ext}`;
      await writeFile(path.join(uploadsDir, filename), bytes);
      return send(req, res, 201, { ok: true, url: `/api/uploads/public/${filename}`, mime: magic.mime, size: bytes.length }, {}, pathname);
    }

    if (req.method === "POST" && pathname === "/api/commands") {
      const input = await bodyJson(req);
      const projectExists = (await projects()).some((item) => item.id === input.projectId);
      if (!projectExists || typeof input.prompt !== "string" || !input.prompt.trim()) {
        return send(req, res, 400, { ok: false, error: "Projekt i polecenie są wymagane." }, {}, pathname);
      }
      const command = {
        id: randomUUID(),
        projectId: input.projectId,
        prompt: input.prompt.trim().slice(0, 4000),
        selection: input.selection || null,
        status: "pending",
        createdAt: Date.now()
      };
      await withFileLock(commandsFile, async () => {
        const list = await readJson(commandsFile, []);
        await writeJson(commandsFile, [command, ...(Array.isArray(list) ? list : [])].slice(0, 200));
      });
      broadcastEvent("command-queued", { commandId: command.id, projectId: command.projectId });
      return send(req, res, 201, {
        ok: true,
        command,
        connected: Date.now() - Number(runtime.lastJarvisSeen || 0) < 45000 || sseClients.size > 0
      }, {}, pathname);
    }

    if (req.method === "GET" && publicLeadMatch) {
      const list = await readJson(leadsFile, []);
      const leads = (Array.isArray(list) ? list : []).filter((lead) => lead.projectId === publicLeadMatch[1]).slice(0, 500);
      return send(req, res, 200, { ok: true, leads }, {}, pathname);
    }

    if (req.method === "GET" && pathname === "/api/public/commands") {
      runtime.lastJarvisSeen = Date.now();
      await updateRuntime();
      const list = await readJson(commandsFile, []);
      const pending = (Array.isArray(list) ? list : []).filter((item) => item.status === "pending");
      return send(req, res, 200, { ok: true, commands: pending }, {}, pathname);
    }

    const commandMatch = pathname.match(/^\/api\/public\/commands\/([a-f0-9-]+)$/i);
    if (req.method === "PUT" && commandMatch) {
      const input = await bodyJson(req);
      const outcome = await withFileLock(commandsFile, async () => {
        const list = await readJson(commandsFile, []);
        const command = (Array.isArray(list) ? list : []).find((item) => item.id === commandMatch[1]);
        if (!command) return null;
        command.status = input.status === "failed" ? "failed" : "done";
        command.error = typeof input.error === "string" ? input.error.slice(0, 1000) : null;
        command.completedAt = Date.now();
        if (typeof input.html === "string" && input.html.trim()) {
          await withFileLock(projectsFile, async () => {
            const projectList = await projects();
            const existing = projectList.find((item) => item.id === command.projectId);
            if (existing) {
              const project = cleanProject({ html: input.html, versionLabel: "Przed zmianą JARVIS AI" }, existing);
              await saveProjects([project, ...projectList.filter((item) => item.id !== project.id)]);
              broadcastEvent("project-updated", { projectId: project.id, source: "jarvis" });
            }
          });
        }
        await writeJson(commandsFile, list);
        return command;
      });
      if (!outcome) return send(req, res, 404, { ok: false, error: "Nie znaleziono polecenia." }, {}, pathname);
      broadcastEvent("command-done", { commandId: outcome.id, projectId: outcome.projectId, status: outcome.status, error: outcome.error });
      return send(req, res, 200, { ok: true, command: outcome }, {}, pathname);
    }

    if (req.method === "GET" && pathname === "/api/projects") {
      const list = await projects();
      return send(req, res, 200, { ok: true, projects: list.map(({ html, versions, ...item }) => ({
        ...item,
        size: html.length,
        versionCount: versions?.length || 0
      })) }, {}, pathname);
    }

    if (req.method === "POST" && (pathname === "/api/projects" || pathname === "/api/public/projects")) {
      const input = await bodyJson(req);
      const { project, matched } = await withFileLock(projectsFile, async () => {
        const list = await projects();
        // P1-4 UPSERT: aktualizuj istniejący projekt po id lub jarvisProjectId zamiast tworzyć duplikaty
        const found = list.find((item) =>
          (typeof input.id === "string" && input.id && item.id === input.id) ||
          (typeof input.jarvisProjectId === "string" && input.jarvisProjectId && item.jarvisProjectId === input.jarvisProjectId)
        );
        const cleaned = cleanProject(input, found);
        await saveProjects([cleaned, ...list.filter((item) => item.id !== cleaned.id)]);
        return { project: cleaned, matched: found };
      });
      broadcastEvent("project-updated", { projectId: project.id, source: matched ? "upsert" : "create" });
      return send(req, res, matched ? 200 : 201, { ok: true, project, upserted: Boolean(matched) }, {}, pathname);
    }

    const projectMatch = pathname.match(/^\/api\/(?:public\/)?projects\/([a-f0-9-]+)$/i);
    if (projectMatch) {
      if (req.method === "GET") {
        const list = await projects();
        const existing = list.find((item) => item.id === projectMatch[1]);
        if (!existing) return send(req, res, 404, { ok: false, error: "Nie znaleziono projektu." }, {}, pathname);
        return send(req, res, 200, { ok: true, project: existing }, {}, pathname);
      }
      if (req.method === "PUT") {
        const input = await bodyJson(req);
        const updated = await withFileLock(projectsFile, async () => {
          const list = await projects();
          const existing = list.find((item) => item.id === projectMatch[1]);
          if (!existing) return null;
          const project = cleanProject(input, existing);
          await saveProjects([project, ...list.filter((item) => item.id !== project.id)]);
          return project;
        });
        if (!updated) return send(req, res, 404, { ok: false, error: "Nie znaleziono projektu." }, {}, pathname);
        broadcastEvent("project-updated", { projectId: updated.id, source: "editor" });
        return send(req, res, 200, { ok: true, project: updated }, {}, pathname);
      }
      if (req.method === "DELETE") {
        const deleted = await withFileLock(projectsFile, async () => {
          const list = await projects();
          const existing = list.find((item) => item.id === projectMatch[1]);
          if (!existing) return false;
          await saveProjects(list.filter((item) => item.id !== existing.id));
          return true;
        });
        if (!deleted) return send(req, res, 404, { ok: false, error: "Nie znaleziono projektu." }, {}, pathname);
        return send(req, res, 200, { ok: true }, {}, pathname);
      }
    }

    if (pathname.startsWith("/api/tunnel") && !isDirectLoopback(req)) {
      return send(req, res, 403, { ok: false, error: "Sterowanie tunelem jest dostępne wyłącznie na urządzeniu lokalnym." }, {}, pathname);
    }

    if (req.method === "POST" && pathname === "/api/tunnel/start") {
      await startTunnel();
      return send(req, res, 202, { ok: true, status: "starting", tunnelUrl, error: tunnelError }, {}, pathname);
    }

    if (req.method === "POST" && pathname === "/api/tunnel/stop") {
      await stopTunnel();
      return send(req, res, 200, { ok: true, status: "stopped" }, {}, pathname);
    }

    if (req.method === "GET" && pathname === "/api/tunnel") {
      return send(req, res, 200, { ok: true, active: Boolean(tunnelUrl), tunnelUrl, error: tunnelError }, {}, pathname);
    }

    if (!isDirectLoopback(req)) {
      return send(req, res, 403, { ok: false, error: "Edytor jest dostępny wyłącznie lokalnie." }, {}, pathname);
    }

    if (await serveStatic(req, res, pathname)) return;
    send(req, res, 404, { ok: false, error: "Nie znaleziono." }, {}, pathname);
  } catch (error) {
    if (res.headersSent || res.writableEnded) return;
    const status = Number(error?.statusCode) || 500;
    if (status >= 500) console.error("[Site OS] Błąd żądania:", error instanceof Error ? error.message : "unknown");
    send(req, res, status, { ok: false, error: error instanceof Error ? error.message : "Błąd Site OS." }, {}, pathname);
  }
});

server.on("clientError", (_err, socket) => {
  if (socket && socket.writable && !socket.destroyed) {
    try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch { /* ignore */ }
  }
  try { socket?.destroy(); } catch { /* ignore */ }
});

const isSocketNoise = (err) => {
  const code = String(err?.code || "");
  return code === "EPIPE" || code === "ECONNRESET" || code === "ERR_STREAM_WRITE_AFTER_END";
};
process.on("unhandledRejection", (reason) => {
  if (isSocketNoise(reason)) return;
  console.error("⚠ [Site OS] nieobsłużone odrzucenie:", reason instanceof Error ? reason.message : String(reason));
});
process.on("uncaughtException", (err) => {
  if (isSocketNoise(err)) return;
  console.error("⚠ [Site OS] nieobsłużony wyjątek:", err instanceof Error ? err.message : String(err));
});

server.on("error", async (error) => {
  if (error?.code !== "EADDRINUSE") {
    console.error("Nie udało się uruchomić JARVIS Site OS:", error instanceof Error ? error.message : error);
    process.exit(1);
  }

  try {
    await connectToRunningInstance();
    process.exit(0);
  } catch (connectionError) {
    console.error(
      "Port " + port + " jest już zajęty:",
      connectionError instanceof Error ? connectionError.message : connectionError
    );
    process.exit(1);
  }
});

server.listen(port, host, async () => {
  await updateRuntime().catch(() => {});
  console.log("");
  console.log("JARVIS Site OS " + version);
  console.log("Edytor: " + localUrl);
  console.log("Kod parowania: " + runtime.pairingCode);
  if (process.argv.includes("--tunnel")) void startTunnel();
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    await stopTunnel();
    for (const [client, cleanup] of sseClients.entries()) {
      cleanup();
      try { client.end(); } catch { /* ignore */ }
    }
    sseClients.clear();
    server.close(() => process.exit(0));
  });
}
