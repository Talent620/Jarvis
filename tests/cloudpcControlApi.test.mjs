// @vitest-environment node
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, it } from "vitest";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let stateRoot;
let port;
let child;
let worker;
let code;
let cookie;
let workerPort;
let shutdownCount = 0;
let serverErrors = "";
const workerLimitUpdates = [];

function request(pathname, { method = "GET", body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1", port, path: pathname, method,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode, headers: res.headers, body: raw ? JSON.parse(raw) : {} });
      });
    });
    req.on("error", reject);
    if (body) req.end(JSON.stringify(body)); else req.end();
  });
}

beforeAll(async () => {
  stateRoot = await mkdtemp(path.join(os.tmpdir(), "cloudpc-control-"));
  worker = http.createServer(async (req, res) => {
    const send = (status, data) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
    if (req.url === "/health" && req.method === "GET") return send(200, {
      ok: true, session_id: "cloudpc-budget-test-session", gpu: "Mock GPU", vram_gb: 24, vram_used_gb: 4,
      model: "mock-model", uptime_sec: 60, expires_in_min: 89, cu_spent_estimated: 2,
      cu_measurement: "estimated_from_user_configured_rate", cu_rate_per_hour_estimated: 2, cu_limit: 10,
    });
    if (req.url === "/api/limits" && req.method === "POST") {
      let raw = ""; for await (const chunk of req) raw += chunk;
      workerLimitUpdates.push(JSON.parse(raw));
      return send(200, { ok: true, ...workerLimitUpdates.at(-1), expires_in_min: 15 });
    }
    if (req.url === "/api/shutdown" && req.method === "POST") {
      shutdownCount += 1;
      return send(200, { ok: true, stopping: true, cu_spent_estimated: 2 });
    }
    send(404, { ok: false });
  });
  await new Promise((resolve) => worker.listen(0, "127.0.0.1", resolve));
  workerPort = worker.address().port;
  const configFile = path.join(stateRoot, "colab.env");
  await writeFile(configFile, `JARVIS_COLAB_URL=http://127.0.0.1:${workerPort}\nJARVIS_COLAB_TOKEN=cloudpc-test-token-value\nJARVIS_COLAB_MAX_CU=10\n`, { mode: 0o600 });
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  child = spawn(process.execPath, [path.join(root, "scripts/cloudpc-control-server.mjs")], {
    cwd: root,
    env: { ...process.env, CLOUDPC_STATE_ROOT: stateRoot, CLOUDPC_CONTROL_PORT: String(port), CLOUDPC_CONTROL_HOST: "127.0.0.1", CLOUDPC_COLAB_CONFIG: configFile },
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.stderr.setEncoding("utf8").on("data", (part) => { serverErrors += part; });
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    try { if ((await request("/_cloudpc/control/health")).body.ok) break; } catch { /* wait for listener */ }
    await delay(50);
  }
  const pairCode = spawn(process.execPath, [path.join(root, "scripts/cloudpc-pair-code.mjs")], {
    cwd: root, env: { ...process.env, CLOUDPC_STATE_ROOT: stateRoot }, stdio: ["ignore", "pipe", "inherit"],
  });
  const output = await new Promise((resolve, reject) => {
    let text = "";
    pairCode.stdout.setEncoding("utf8").on("data", (part) => { text += part; });
    pairCode.on("error", reject);
    pairCode.on("close", (status) => status === 0 ? resolve(text) : reject(new Error(`Pair code CLI exited ${status}`)));
  });
  code = output.match(/:\s*([A-Za-z0-9_-]{20,})\s*$/m)?.[1];
  assert.ok(code, "pair-code command emits a one-time code to its caller");
});

afterAll(async () => {
  child?.kill("SIGTERM");
  if (worker?.listening) await new Promise((resolve) => worker.close(resolve));
  await delay(30);
  if (stateRoot) await rm(stateRoot, { recursive: true, force: true });
});

describe("loopback Cloud Control API security", () => {
  it("requires one-time pairing and issues an HttpOnly session cookie", async () => {
    const unauthenticated = await request("/api/cloud-control/status");
    assert.equal(unauthenticated.status, 401);
    const notebookUnauthenticated = await request("/api/cloud-control/notebook");
    assert.equal(notebookUnauthenticated.status, 401);
    const paired = await request("/api/cloud-control/pair", {
      method: "POST", body: { code }, headers: { origin: "https://laptop.example.ts.net", "x-jarvis-original-origin": "https://laptop.example.ts.net", "x-jarvis-original-host": "laptop.example.ts.net" },
    });
    assert.equal(paired.status, 200);
    cookie = String(paired.headers["set-cookie"] || "").split(";")[0];
    assert.match(String(paired.headers["set-cookie"]), /HttpOnly/);
    assert.match(String(paired.headers["set-cookie"]), /SameSite=Strict/);
    assert.match(String(paired.headers["set-cookie"]), /Secure/);
    assert.ok(cookie.includes("jarvis_cloud_session="));
  });

  it("exposes system telemetry after pairing without leaking colab secrets", async () => {
    const status = await request("/api/cloud-control/status", { headers: { cookie } });
    assert.equal(status.status, 200, serverErrors);
    assert.equal(typeof status.body.sampledAt, "string");
    assert.equal(typeof status.body.host.cores, "number");
    assert.equal(status.body.colabBudget.actualBalanceCu, null);
    assert.equal(status.body.colabBudget.sessionLimitCu, 10);
    assert.equal(status.body.colabBudget.monthlyLedgerValid, true);
    assert.equal(status.body.services.colab.state, "online");
    assert.equal(status.body.colabBudget.measurement, "estimated");
    assert.equal(JSON.stringify(status.body).includes("cloudpc-test-token-value"), false);
    assert.equal(Object.hasOwn(status.body.services.colab, "token"), false);
    const key = await readFile(path.join(stateRoot, "control-session.key"));
    assert.equal(key.length, 32);
  });

  it("serves the current local Colab notebook only to the paired browser", async () => {
    const notebook = await request("/api/cloud-control/notebook", { headers: { cookie } });
    assert.equal(notebook.status, 200, serverErrors);
    assert.match(String(notebook.headers["content-disposition"]), /JARVIS_COLAB_LIVE_PHONE\.ipynb/);
    assert.equal(notebook.body.nbformat, 4);
    assert.ok(Array.isArray(notebook.body.cells));
  });

  it("persists a shared CU budget, applies it to the worker, and auto-stops at the safety margin", async () => {
    const saved = await request("/api/cloud-control/budget", {
      method: "POST",
      body: { sessionLimitCu: 1, monthlyLimitCu: 20, sessionMaxMinutes: 15, autoStopOnLimit: true },
      headers: { cookie, origin: "http://127.0.0.1:4173", "x-jarvis-original-origin": "http://127.0.0.1:4173" },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.workerUpdate, "applied");
    assert.deepEqual(workerLimitUpdates.at(-1), { session_max_min: 15, cu_limit: 1 });
    const status = await request("/api/cloud-control/status", { headers: { cookie } });
    assert.equal(status.status, 200, serverErrors);
    assert.equal(status.body.colabBudget.monthlyLimitCu, 20);
    assert.equal(status.body.colabBudget.monthlyUsedCu, 2);
    assert.equal(status.body.colabBudget.monthlyRemainingCu, 18);
    assert.equal(shutdownCount, 1);
  });

  it("rejects replayed pairing codes, untrusted origins, and arbitrary actions", async () => {
    const replay = await request("/api/cloud-control/pair", {
      method: "POST", body: { code }, headers: { origin: "http://127.0.0.1:4173", "x-jarvis-original-origin": "http://127.0.0.1:4173" },
    });
    assert.equal(replay.status, 401);
    const origin = await request("/api/cloud-control/actions", {
      method: "POST", body: { action: "start" }, headers: { cookie, origin: "https://attacker.example", "x-jarvis-original-origin": "https://attacker.example" },
    });
    assert.equal(origin.status, 403);
    const action = await request("/api/cloud-control/actions", {
      method: "POST", body: { action: "bash", command: "rm -rf /" }, headers: { cookie, origin: "http://127.0.0.1:4173", "x-jarvis-original-origin": "http://127.0.0.1:4173" },
    });
    assert.equal(action.status, 400);
    assert.equal(action.body.error, "Akcja spoza dozwolonej listy.");
  });
});
