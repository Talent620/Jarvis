// Natywna integracja z Kalendarzem Google dla aplikacji DESKTOP (.exe).
// Używa przepływu OAuth „dla aplikacji desktopowych" (pętla loopback na 127.0.0.1) —
// pasuje do danych typu „installed" (redirect http://localhost). NIE wymaga serwera/BFF.
// Sekret OAuth podaje użytkownik w ustawieniach (nie jest wbudowany w kod).

const http = require("http");
const https = require("https");
const nodeCrypto = require("crypto");
// URL / URLSearchParams są globalne w Node ≥10 — bez ponownego require (no-redeclare).

const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/colaboratory",
  "https://www.googleapis.com/auth/drive.readonly",
].join(" ");

const COLAB_ONLY_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/colaboratory",
  "https://www.googleapis.com/auth/drive.readonly",
].join(" ");

function noCrlf(s) {
  return String(s ?? "").replace(/[\r\n]+/g, " ").trim();
}

// Mały klient HTTPS zwracający sparsowany JSON (Electron main bywa bez globalnego fetch).
function httpsJson(method, urlStr, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const data = body == null ? null : Buffer.from(body);
    const req = https.request(
      { method, hostname: u.hostname, path: u.pathname + u.search, timeout: 20000, headers: { ...headers, ...(data ? { "content-length": data.length } : {}) } },
      (res) => {
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => {
          try {
            const j = buf ? JSON.parse(buf) : {};
            if (res.statusCode >= 400) reject(new Error(j.error?.message || j.error_description || j.error || `HTTP ${res.statusCode}`));
            else resolve(j);
          } catch {
            reject(new Error(`Zła odpowiedź Google (${res.statusCode}).`));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Timeout połączenia z Google API.")));
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

// Zbuduj URL zgody Google dla danego portu loopback (czyste — testowalne).
function buildAuthUrl(clientId, port, state = "", scopeOverride = SCOPES) {
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("client_id", clientId);
  auth.searchParams.set("redirect_uri", `http://localhost:${port}`);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", scopeOverride || SCOPES);
  auth.searchParams.set("access_type", "offline");
  auth.searchParams.set("prompt", "consent");
  if (state) auth.searchParams.set("state", state);
  return auth.toString();
}

function form(obj) {
  return new URLSearchParams(obj).toString();
}

async function exchangeCode({ clientId, clientSecret, code, redirectUri }) {
  return httpsJson("POST", "https://oauth2.googleapis.com/token", {
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
}

async function refreshAccessTokenDetailed({ clientId, clientSecret, refresh_token }) {
  const d = await httpsJson("POST", "https://oauth2.googleapis.com/token", {
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form({ client_id: clientId, client_secret: clientSecret, refresh_token, grant_type: "refresh_token" }),
  });
  if (!d.access_token) throw new Error("Brak access_token (połącz Google ponownie).");
  return {
    access_token: d.access_token,
    expires_in: Number(d.expires_in || 3500),
  };
}

async function refreshAccessToken(opts) {
  const res = await refreshAccessTokenDetailed(opts);
  return res.access_token;
}

// Pełna pętla logowania: start serwera loopback, otwarcie przeglądarki, odbiór code + weryfikacja state,
// wymiana na refresh_token. openUrl = funkcja otwierająca URL w przeglądarce (shell.openExternal).
function connectGoogle({ clientId, clientSecret, openUrl, scope = SCOPES }) {
  return new Promise((resolve) => {
    let done = false;
    const expectedState = nodeCrypto.randomBytes(16).toString("hex");
    let server = null;
    const closeSrv = () => {
      try {
        if (server) {
          server.closeAllConnections?.();
          server.close();
        }
      } catch { /* ignore */ }
    };
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        closeSrv();
        resolve({ ok: false, error: "Upłynął czas logowania (3 min)." });
      }
    }, 180000);
    const finish = (r) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        closeSrv();
        resolve(r);
      }
    };
    server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url || "/", "http://localhost");
        if (u.pathname === "/favicon.ico") { res.statusCode = 204; res.end(); return; }
        const code = u.searchParams.get("code");
        const err = u.searchParams.get("error");
        const gotState = u.searchParams.get("state") || "";
        if (err) {
          res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
          res.end("Odmowa dostępu w Google. Możesz zamknąć tę kartę.");
          return finish({ ok: false, error: err });
        }
        if (!gotState || gotState !== expectedState) {
          res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
          res.end("Niezgodny parametr bezpieczeństwa OAuth (state). Spróbuj połączyć ponownie.");
          return finish({ ok: false, error: "invalid_oauth_state" });
        }
        if (!code) {
          res.statusCode = 400;
          res.end("Brak kodu autoryzacji.");
          return finish({ ok: false, error: "missing_oauth_code" });
        }
        const port = server.address().port;
        const tok = await exchangeCode({ clientId, clientSecret, code, redirectUri: `http://localhost:${port}` });
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<html><body style='background:#04070f;color:#6ce7ff;font-family:sans-serif;text-align:center;padding-top:60px'><h2>✅ Połączono z kontem Google (JARVIS)</h2><p>Możesz wrócić do JARVIS-a i zamknąć tę kartę.</p></body></html>");
        if (!tok.refresh_token && !tok.access_token) return finish({ ok: false, error: "Brak refresh_token — w koncie Google odłącz aplikację i spróbuj ponownie." });
        finish({ ok: true, refresh_token: tok.refresh_token || "", access_token: tok.access_token || "" });
      } catch (e) {
        try { res.statusCode = 500; res.end("Błąd autoryzacji OAuth."); } catch { /* ignore */ }
        finish({ ok: false, error: e && e.message ? e.message : String(e) });
      }
    });
    server.on("error", (e) => finish({ ok: false, error: e.message }));
    server.listen(0, "127.0.0.1", () => {
      openUrl(buildAuthUrl(clientId, server.address().port, expectedState, scope));
    });
  });
}

function connectColabOAuth({ clientId, clientSecret, openUrl }) {
  return connectGoogle({ clientId, clientSecret, openUrl, scope: COLAB_ONLY_SCOPES });
}

async function calAdd({ accessToken, summary, start, end, location }) {
  return httpsJson("POST", "https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      summary,
      location: location || undefined,
      start: { dateTime: new Date(start).toISOString() },
      end: { dateTime: new Date(end || new Date(new Date(start).getTime() + 3600000)).toISOString() },
    }),
  });
}

async function calList({ accessToken, timeMin, timeMax, max = 10 }) {
  const p = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: String(max) });
  if (timeMin) p.set("timeMin", timeMin); else p.set("timeMin", new Date().toISOString());
  if (timeMax) p.set("timeMax", timeMax);
  const d = await httpsJson("GET", `https://www.googleapis.com/calendar/v3/calendars/primary/events?${p}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  return (d.items || []).map((e) => ({ start: e.start?.dateTime || e.start?.date, summary: e.summary, location: e.location }));
}

function b64urlMime(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Wyślij e-mail przez Gmail API (ten sam token co kalendarz; scope gmail.send).
async function gmailSend({ accessToken, to, subject, body, threadId, inReplyTo }) {
  const sTo = noCrlf(to);
  const sSubj = noCrlf(subject);
  const headers = [
    `To: ${sTo}`,
    `Subject: =?UTF-8?B?${Buffer.from(sSubj, "utf8").toString("base64")}?=`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: base64",
  ];
  if (inReplyTo) {
    const mid = noCrlf(inReplyTo);
    const norm = /^<.*>$/.test(mid) ? mid : `<${mid}>`;
    headers.push(`In-Reply-To: ${norm}`);
    headers.push(`References: ${norm}`);
  }
  const raw = headers.join("\r\n") + "\r\n\r\n" + Buffer.from(String(body || ""), "utf8").toString("base64");
  const payload = { raw: b64urlMime(raw) };
  if (threadId) payload.threadId = threadId;
  return httpsJson("POST", "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

// Lista wiadomości (nagłówki: od, temat, data) — do podsumowań/odczytu (równolegle z limitem współbieżności).
async function gmailList({ accessToken, query = "", max = 10 }) {
  const list = await httpsJson("GET", `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${max}&q=${encodeURIComponent(query)}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const refs = (list.messages || []).slice(0, max);
  const messages = [];
  for (let i = 0; i < refs.length; i += 5) {
    const chunk = refs.slice(i, i + 5);
    const resolved = await Promise.all(
      chunk.map(async (m) => {
        const msg = await httpsJson("GET", `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, {
          headers: { authorization: `Bearer ${accessToken}` },
        });
        const h = msg.payload?.headers || [];
        const get = (n) => (h.find((x) => x.name === n) || {}).value || "";
        return { id: m.id, threadId: msg.threadId || m.threadId, from: get("From"), subject: get("Subject"), date: get("Date"), snippet: msg.snippet || "" };
      }),
    );
    messages.push(...resolved);
  }
  return { messages };
}

// Pełna treść wiadomości po id — natywny odpowiednik BFF /v1/gmail/get na desktopie.
async function gmailGet({ accessToken, id }) {
  if (!id) throw new Error("Brak id wiadomości.");
  const msg = await httpsJson("GET", `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const headers = msg.payload?.headers || [];
  const get = (n) => (headers.find((x) => String(x.name || "").toLowerCase() === n.toLowerCase()) || {}).value || "";
  const decodePart = (data) => {
    try { return Buffer.from(String(data || ""), "base64url").toString("utf8"); } catch { return ""; }
  };
  const findMime = (part, mime) => {
    if (!part) return "";
    if (part.mimeType === mime && part.body?.data) return decodePart(part.body.data);
    for (const sub of part.parts || []) {
      const hit = findMime(sub, mime);
      if (hit) return hit;
    }
    return "";
  };
  let bodyText = findMime(msg.payload, "text/plain");
  if (!bodyText && msg.payload?.body?.data) bodyText = decodePart(msg.payload.body.data);
  if (!bodyText) {
    const html = findMime(msg.payload, "text/html");
    if (html) {
      bodyText = html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }
  }
  return {
    id: msg.id,
    threadId: msg.threadId || "",
    from: get("From"),
    to: get("To"),
    subject: get("Subject"),
    date: get("Date"),
    messageId: get("Message-ID"),
    body: (bodyText || msg.snippet || "").slice(0, 16000),
  };
}

module.exports = { buildAuthUrl, exchangeCode, refreshAccessToken, refreshAccessTokenDetailed, connectGoogle, connectColabOAuth, calAdd, calList, gmailSend, gmailList, gmailGet, SCOPES, COLAB_ONLY_SCOPES };
