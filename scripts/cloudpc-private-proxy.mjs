#!/usr/bin/env node
import http from "node:http";
import { hasCloudSession } from "./cloudpc-auth.mjs";
const HOST = "127.0.0.1";
const PORT = Number(process.env.CLOUDPC_PRIVATE_PROXY_PORT || 4174);
const UI_PORT = Number(process.env.JARVIS_UI_PORT || 4173);
const FORGE_PORT = Number(process.env.FORGE_PORT || 3220);
const LIVE_PORT = Number(process.env.JARVIS_LIVE_PORT || 3230);
const CONTROL_PORT = Number(process.env.CLOUDPC_CONTROL_PORT || 4175);

function allowedBrowserOrigin(origin, requestHost) {
  try {
    const url = new URL(origin);
    return ["http://127.0.0.1:4173", "http://localhost:4173", "http://127.0.0.1:4174", "http://localhost:4174", "http://127.0.0.1:5173", "http://localhost:5173"].includes(url.origin) ||
      (url.protocol === "https:" && (url.hostname.toLowerCase().endsWith(".ts.net") || url.hostname.toLowerCase().endsWith(".trycloudflare.com")) && url.host.toLowerCase() === String(requestHost || "").toLowerCase());
  } catch { return false; }
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin || !allowedBrowserOrigin(origin, req.headers.host)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "Origin",
  };
}

function requiresPairing(pathname) {
  return pathname === "/api/forge" || pathname.startsWith("/api/forge/") || pathname === "/api/live" || pathname.startsWith("/api/live/");
}

function unauthorized(res) {
  res.writeHead(401, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify({ error: "Wymagane jednorazowe parowanie Cloud Control." }));
}

function route(pathname, upgrade = false) {
  if (pathname === "/api/cloud-control" || pathname.startsWith("/api/cloud-control/")) {
    if (upgrade) return null;
    return { port: CONTROL_PORT, path: pathname };
  }
  const prefixes = ["/api/forge", "/api/live"];
  for (const prefix of prefixes) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      const port = prefix === "/api/forge" ? FORGE_PORT : LIVE_PORT;
      const suffix = pathname.slice(prefix.length) || "/";
      if (upgrade && prefix !== "/api/live") return null;
      if (upgrade && !suffix.startsWith("/ws/")) return null;
      return { port, path: suffix };
    }
  }
  return upgrade ? null : { port: UI_PORT, path: pathname };
}

function forwardHeaders(incoming, targetPort, upgrade = false) {
  const headers = { ...incoming.headers, host: `${HOST}:${targetPort}` };
  headers["x-jarvis-original-origin"] = incoming.headers.origin || "";
  headers["x-jarvis-original-host"] = incoming.headers.host || "";
  if (headers.origin) headers.origin = `http://${HOST}:${targetPort}`;
  if (upgrade) {
    headers.connection = "Upgrade";
    headers.upgrade = "websocket";
  }
  return headers;
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/_cloudpc/health") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: true, bind: HOST }));
    return;
  }
  if ((req.url || "").split("?", 1)[0].startsWith("/api/cloud-control") && req.method === "OPTIONS") {
    const headers = corsHeaders(req);
    if (!Object.keys(headers).length && req.headers.origin) {
      res.writeHead(403, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ error: "Origin niedozwolony." }));
      return;
    }
    res.writeHead(204, { ...headers, "cache-control": "no-store" });
    res.end();
    return;
  }
  let parsed;
  try { parsed = new URL(req.url || "/", `http://${HOST}:${PORT}`); } catch {
    res.writeHead(400).end("Invalid request URL");
    return;
  }
  if (requiresPairing(parsed.pathname) && !hasCloudSession(req.headers.cookie)) return unauthorized(res);
  const target = route(parsed.pathname);
  const upstream = http.request({
    host: HOST,
    port: target.port,
    method: req.method,
    path: `${target.path}${parsed.search}`,
    headers: forwardHeaders(req, target.port),
    timeout: 30_000,
  }, (response) => {
    res.writeHead(response.statusCode || 502, response.statusMessage, { ...response.headers, ...corsHeaders(req) });
    response.pipe(res);
  });
  upstream.on("timeout", () => upstream.destroy(new Error("upstream timeout")));
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("Jarvis local service unavailable");
  });
  req.pipe(upstream);
});

server.on("upgrade", (req, socket, head) => {
  let parsed;
  try { parsed = new URL(req.url || "/", `http://${HOST}:${PORT}`); } catch {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return;
  }
  if (requiresPairing(parsed.pathname) && !hasCloudSession(req.headers.cookie)) {
    socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    return;
  }
  const target = route(parsed.pathname, true);
  if (!target) {
    socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    return;
  }
  const upstream = http.request({
    host: HOST,
    port: target.port,
    method: "GET",
    path: `${target.path}${parsed.search}`,
    headers: forwardHeaders(req, target.port, true),
  });
  upstream.on("upgrade", (response, upstreamSocket, upstreamHead) => {
    const status = response.statusCode || 101;
    const reason = response.statusMessage || "Switching Protocols";
    const lines = [`HTTP/1.1 ${status} ${reason}`];
    for (const [name, value] of Object.entries(response.headers)) {
      if (Array.isArray(value)) for (const item of value) lines.push(`${name}: ${item}`);
      else if (value !== undefined) lines.push(`${name}: ${value}`);
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (upstreamHead?.length) socket.write(upstreamHead);
    if (head?.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
    const close = () => { upstreamSocket.destroy(); socket.destroy(); };
    upstreamSocket.on("error", close);
    socket.on("error", close);
    upstreamSocket.on("close", () => socket.destroy());
    socket.on("close", () => upstreamSocket.destroy());
  });
  upstream.on("response", (response) => {
    socket.end(`HTTP/1.1 ${response.statusCode || 502} ${response.statusMessage || "Bad Gateway"}\r\nConnection: close\r\n\r\n`);
  });
  upstream.on("error", () => socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"));
  upstream.end();
});

server.listen(PORT, HOST, () => {
  process.stdout.write(`Jarvis private tailnet proxy listening on ${HOST}:${PORT}\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
