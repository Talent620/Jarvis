// @vitest-environment node
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { Buffer } from "node:buffer";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, it } from "vitest";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const servers = [];
let child;
let proxyPort;
let stateRoot;
let sessionCookie;
const ports = {};
const seen = [];

function getJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { raw += chunk; });
      res.on("end", () => resolve({
        ok: (res.statusCode || 500) >= 200 && (res.statusCode || 500) < 300,
        status: res.statusCode || 500,
        json: async () => JSON.parse(raw),
      }));
    });
    req.on("error", reject);
  });
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return server.address().port;
}

function mockService(label) {
  const server = http.createServer((req, res) => {
    seen.push({ label, path: req.url, host: req.headers.host, origin: req.headers.origin, originalHost: req.headers["x-jarvis-original-host"] });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ label, path: req.url, host: req.headers.host, origin: req.headers.origin }));
  });
  server.on("upgrade", (req, socket) => {
    seen.push({ label, upgrade: true, path: req.url, host: req.headers.host, origin: req.headers.origin });
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
    socket.destroy();
  });
  return server;
}

beforeAll(async () => {
  stateRoot = await mkdtemp(path.join(os.tmpdir(), "cloudpc-proxy-"));
  const sessionKey = randomBytes(32);
  await writeFile(path.join(stateRoot, "control-session.key"), sessionKey, { mode: 0o600 });
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 60_000, nonce: "proxy-test" })).toString("base64url");
  const signature = createHmac("sha256", sessionKey).update(payload).digest("base64url");
  sessionCookie = `jarvis_cloud_session=${payload}.${signature}`;
  ports.ui = await listen(mockService("ui"));
  ports.forge = await listen(mockService("forge"));
  ports.live = await listen(mockService("live"));
  ports.control = await listen(mockService("control"));
  proxyPort = await listen(http.createServer()).then(async (port) => {
    const server = servers.pop();
    await new Promise((resolve) => server.close(resolve));
    return port;
  });
  child = spawn(process.execPath, [path.join(repoRoot, "scripts/cloudpc-private-proxy.mjs")], {
    cwd: repoRoot,
    env: {
      ...process.env,
      CLOUDPC_PRIVATE_PROXY_PORT: String(proxyPort),
      JARVIS_UI_PORT: String(ports.ui),
      FORGE_PORT: String(ports.forge),
      JARVIS_LIVE_PORT: String(ports.live),
      CLOUDPC_CONTROL_PORT: String(ports.control),
      CLOUDPC_STATE_ROOT: stateRoot,
    },
    stdio: "ignore",
  });
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    try {
      const res = await getJson(`http://127.0.0.1:${proxyPort}/_cloudpc/health`);
      if (res.ok) return;
    } catch { /* wait for listener */ }
    await delay(50);
  }
  throw new Error("Private proxy test process did not start");
});

afterAll(async () => {
  child?.kill("SIGTERM");
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  if (stateRoot) await rm(stateRoot, { recursive: true, force: true });
});

describe("Jarvis private tailnet proxy routing", () => {
  it("routes UI, Forge and Live APIs only to loopback services and rewrites upstream origin", async () => {
    for (const [pathname, expectedLabel, expectedPath] of [
      ["/assets/main.js", "ui", "/assets/main.js"],
      ["/api/forge/api/health?probe=1", "forge", "/api/health?probe=1"],
      ["/api/live/api/session", "live", "/api/session"],
    ]) {
      const res = await getJson(`http://127.0.0.1:${proxyPort}${pathname}`, { origin: "https://laptop.example.ts.net", cookie: sessionCookie });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.label, expectedLabel);
      assert.equal(data.path, expectedPath);
      assert.equal(data.host, `127.0.0.1:${ports[expectedLabel]}`);
      assert.equal(data.origin, `http://127.0.0.1:${ports[expectedLabel]}`);
    }
  });

  it("routes Cloud Control API to its separate loopback service and allows only local UI or tailnet origins", async () => {
    const res = await getJson(`http://127.0.0.1:${proxyPort}/api/cloud-control/status`, { origin: "http://127.0.0.1:4173" });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.label, "control");
    assert.equal(data.path, "/api/cloud-control/status");
    assert.equal(data.host, `127.0.0.1:${ports.control}`);
    assert.equal(data.origin, `http://127.0.0.1:${ports.control}`);
    assert.equal(seen.at(-1).originalHost, `127.0.0.1:${proxyPort}`);
    const notebook = await getJson(`http://127.0.0.1:${proxyPort}/api/cloud-control/notebook`, { origin: "http://127.0.0.1:4173", cookie: sessionCookie });
    assert.equal(notebook.status, 200);
    assert.equal(seen.at(-1).path, "/api/cloud-control/notebook");

    const options = await new Promise((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1", port: proxyPort, path: "/api/cloud-control/pair", method: "OPTIONS",
        headers: { Origin: "http://127.0.0.1:4173", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
      }, (res2) => { res2.resume(); res2.on("end", () => resolve(res2)); });
      req.on("error", reject); req.end();
    });
    assert.equal(options.statusCode, 204);
    assert.equal(options.headers["access-control-allow-origin"], "http://127.0.0.1:4173");

    const denied = await new Promise((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1", port: proxyPort, path: "/api/cloud-control/pair", method: "OPTIONS",
        headers: { Origin: "https://attacker.example", "Access-Control-Request-Method": "POST" },
      }, (res2) => { res2.resume(); res2.on("end", () => resolve(res2)); });
      req.on("error", reject); req.end();
    });
    assert.equal(denied.statusCode, 403);
  });

  it("allows only the active tailnet host as a credentialed browser origin", async () => {
    const options = (origin) => new Promise((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1", port: proxyPort, path: "/api/cloud-control/pair", method: "OPTIONS",
        headers: { Host: "laptop.example.ts.net", Origin: origin, "Access-Control-Request-Method": "POST" },
      }, (res) => { res.resume(); res.on("end", () => resolve(res)); });
      req.on("error", reject); req.end();
    });
    const allowed = await options("https://laptop.example.ts.net");
    assert.equal(allowed.statusCode, 204);
    assert.equal(allowed.headers["access-control-allow-origin"], "https://laptop.example.ts.net");
    const denied = await options("https://another-device.ts.net");
    assert.equal(denied.statusCode, 403);
  });

  it("requires a valid paired browser session before forwarding Forge and Live APIs", async () => {
    const res = await getJson(`http://127.0.0.1:${proxyPort}/api/forge/api/health`);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, "Wymagane jednorazowe parowanie Cloud Control.");
  });

  it("routes the Live WebSocket path and rejects non-Live upgrades", async () => {
    const key = Buffer.from("jarvis-private-proxy-test").toString("base64");
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        host: "127.0.0.1",
        port: proxyPort,
        path: "/api/live/ws/live?sessionId=test",
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": key,
          Origin: "https://laptop.example.ts.net",
          Cookie: sessionCookie,
        },
      });
      req.on("upgrade", (res, socket) => {
        resolve({ status: res.statusCode, socket });
        socket.destroy();
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(response.status, 101);
    assert.ok(seen.some((item) => item.label === "live" && item.upgrade && item.path === "/ws/live?sessionId=test"));
  });
});
