#!/usr/bin/env node
/**
 * JARVIS FORGE — Lokalny serwer HTTP + SSE (Loopback-only, 127.0.0.1:3220).
 *
 * Wzorowany na utwardzonym `site-os/server.mjs`:
 * - Wyłącznie loopback (`127.0.0.1`), ochrona przed DNS rebinding (`Host`),
 *   brak akceptacji `Origin: null` i obcych originów, wymagany nagłówek `X-Forge-Client`,
 *   losowy token sesyjny zapisywany w `.jarvis-forge/runtime/connection.json` (dla Electrona IPC).
 * - Twardy limit klientów SSE (`MAX_SSE_CLIENTS = 16`) i czyste zwalnianie timerów.
 * - Klucze API przekazane z UI Jarvisa w `POST /api/runs` żyją wyłącznie w pamięci RAM na czas runu
 *   i NIGDY nie są zapisywane w logach, checkpointach ani pamięci doświadczeń.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile, redactDeep, safeEqual, sanitizeChildEnv } from "./security.mjs";
import { buildRepoMap, scanRepository } from "./repo-intel.mjs";
import { createExperienceMemory } from "./memory.mjs";
import { createProviderPool, resolveApexFrontierCascade } from "./providers.mjs";
import { createInfinityRouter } from "./infinity-router.mjs";
import { probeBubblewrapSupport } from "./workspace.mjs";
import { buildForgeBeaconStatus, createBeaconEtaStore } from "./beacon.mjs";
import {
  inspectRecentForgeCommits,
  safeRevertForgeCommit,
} from "./self-heal-watchdog.mjs";
import { analyzeModulePurposeAndFit } from "./architecture-harmony.mjs";
import {
  getHarnessesAndAccountsStatus,
  launchInteractiveHarnessLogin,
  runCliHarness,
} from "./cli-harnesses.mjs";
import { loadGuardrailConfig, saveGuardrailConfig } from "./guardrail-prompts.mjs";
import { createBackgroundForgeDaemon } from "./background-daemon.mjs";
import { FORGE_MODEL_CATALOG, routeForgeModelByComplexity } from "./model-catalog-router.mjs";
import {
  getDailyImproverStatus,
  parseNvidiaKeyPool,
  runDailyFreeImprovementCycle,
  updateDailyImproverConfig,
} from "./daily-free-improver.mjs";
import { createNonstopAutonomousQueue } from "./nonstop-autonomous-queue.mjs";
import { verifyModalPromoStatus } from "./budget.mjs";
import { createForgeStore, executeCompetitiveForgeRun, executeForgeRun, rollbackForgeRun } from "./engine.mjs";
import {
  decideAutopilotMission,
  enforceBudgetPolicyGuard,
  executeAutopilotMission,
  planAutopilotMission,
  resumeAutopilotMission,
} from "./autopilot.mjs";

const VERSION = "1.1.0";
const MAX_BODY_BYTES = 1_500_000;
const MAX_SSE_CLIENTS = Math.max(4, Number(process.env.FORGE_MAX_SSE_CLIENTS || 16));
const ALLOWED_CLIENTS = new Set(["jarvis-ui", "cli", "electron"]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

function isLoopbackAddress(addr) {
  const ip = String(addr || "");
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

function isLocalOrigin(origin) {
  if (!origin) return true;
  if (origin === "null") return false;
  try {
    const u = new URL(origin);
    return (u.protocol === "http:" || u.protocol === "https:") && LOOPBACK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function isAllowedHostHeader(hostHeader) {
  if (!hostHeader) return false;
  const host = String(hostHeader).trim().toLowerCase().replace(/:\d+$/, "");
  return LOOPBACK_HOSTS.has(host);
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Forge-Token, X-Forge-Client, Authorization",
    Vary: "Origin",
  };
  if (origin && isLocalOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function isTrustedSessionRequest(req) {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
  if (!isAllowedHostHeader(req.headers.host)) return false;
  if (req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"] || req.headers.forwarded) return false;
  const client = String(req.headers["x-forge-client"] || "").trim().toLowerCase();
  if (!ALLOWED_CLIENTS.has(client)) return false;
  if (!isLocalOrigin(req.headers.origin)) return false;
  return true;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Payload przekracza limit 1.5 MB."));
        return;
      }
      raw += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch { reject(new Error("Niepoprawny JSON w treści żądania.")); }
    });
    req.on("error", reject);
  });
}

function sendJson(req, res, status, payload) {
  const safe = redactDeep(payload).value;
  const body = JSON.stringify(safe, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...corsHeaders(req),
  });
  res.end(body);
}

const SAVE_KEY_ENV_MAP = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  siliconflow: "SILICONFLOW_API_KEY",
  nvidia: "NVIDIA_API_KEYS",
  cohere: "COHERE_API_KEY",
  mistral: "MISTRAL_API_KEY",
  cerebras: "CEREBRAS_API_KEY",
};

function resolveDotenvPath() {
  return process.env.FORGE_DOTENV_PATH || path.join(os.homedir(), ".config", "jarvis", ".env");
}

function upsertEnvFileKey(filePath, envName, newValue) {
  const safeVal = String(newValue || "").replace(/[\r\n]+/g, "").trim();
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  let content = "";
  if (fs.existsSync(filePath)) {
    content = fs.readFileSync(filePath, "utf8");
  }
  const lines = content ? content.split(/\r?\n/) : [];
  let replaced = false;
  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) return line;
    const k = trimmed.slice(0, eq).trim();
    if (k === envName) {
      replaced = true;
      return `${envName}=${safeVal}`;
    }
    return line;
  });
  if (!replaced) {
    if (nextLines.length > 0 && nextLines[nextLines.length - 1] !== "") nextLines.push("");
    nextLines.push(`${envName}=${safeVal}`);
  }
  atomicWriteFile(filePath, nextLines.join("\n").replace(/\n*$/, "\n"), { mode: 0o600 });
}

function enrichForgeProcessPath() {
  const home = os.homedir();
  const extra = [
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".local", "bin"),
    path.join(home, ".local", "ollama", "bin"),
  ];
  const parts = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of extra) {
    if (!parts.includes(dir)) parts.unshift(dir);
  }
  process.env.PATH = parts.join(path.delimiter);
}

function loadDefaultJarvisEnvKeys() {
  const out = {};
  if (process.env.VITEST || process.env.FORGE_DISABLE_DOTENV === "1") return out;
  enrichForgeProcessPath();
  const candidates = [
    path.join(os.homedir(), ".gemini", ".env"),
    resolveDotenvPath(),
  ];
  const parsed = {};
  for (const envPath of candidates) {
    try {
      if (!fs.existsSync(envPath)) continue;
      const raw = fs.readFileSync(envPath, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const k = trimmed.slice(0, eq).trim().replace(/^export\s+/, "");
        let v = trimmed.slice(eq + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1).trim();
        }
        if (v) parsed[k] = v;
      }
    } catch { /* ignore unreadable dotenv */ }
  }
  for (const [k, v] of Object.entries(parsed)) {
    if (!process.env[k] && v) process.env[k] = v;
  }
  const nvKeys = parseNvidiaKeyPool(parsed);
  if (nvKeys.length > 0) out.nvidia = nvKeys.join(",");
  if (parsed.COHERE_API_KEY) out.cohere = parsed.COHERE_API_KEY;
  if (parsed.CEREBRAS_API_KEY) out.cerebras = parsed.CEREBRAS_API_KEY;
  if (parsed.MISTRAL_API_KEY) out.mistral = parsed.MISTRAL_API_KEY;
  if (parsed.GEMINI_API_KEY || parsed.GOOGLE_API_KEY) out.gemini = parsed.GEMINI_API_KEY || parsed.GOOGLE_API_KEY;
  if (parsed.GROQ_API_KEY) out.groq = parsed.GROQ_API_KEY;
  if (parsed.OPENROUTER_API_KEY) out.openrouter = parsed.OPENROUTER_API_KEY;
  if (parsed.SILICONFLOW_API_KEY) out.siliconflow = parsed.SILICONFLOW_API_KEY;
  if (parsed.ANTHROPIC_API_KEY) out.anthropic = parsed.ANTHROPIC_API_KEY;
  return out;
}

/** Utwórz instancję serwera Jarvis Forge (eksportowalne do testów integracyjnych bez zamykania procesu). */
export function createForgeServer({
  defaultRepoRoot = process.cwd(),
  port = Number(process.env.FORGE_PORT || 3220),
  host = "127.0.0.1",
  runtimeDir = process.env.FORGE_RUNTIME_DIR || path.join(defaultRepoRoot, ".jarvis-forge", "runtime"),
  providerPool: injectedPool = null,
  daemonHarnessRunner = undefined,
} = {}) {
  const rootDefault = path.resolve(defaultRepoRoot);
  const token = crypto.randomBytes(24).toString("hex");
  const serverRuntimeKeys = injectedPool ? {} : loadDefaultJarvisEnvKeys();
  let cachedRoutingHarnessSnap = { at: 0, harnesses: [] };
  const getRoutingHarnesses = () => {
    const now = Date.now();
    if (now - cachedRoutingHarnessSnap.at < 30_000 && cachedRoutingHarnessSnap.harnesses.length > 0) {
      return cachedRoutingHarnessSnap.harnesses;
    }
    const snap = getHarnessesAndAccountsStatus({ runtimeKeys: serverRuntimeKeys, skipVersionProbe: true });
    cachedRoutingHarnessSnap = { at: now, harnesses: snap.harnesses || [] };
    return cachedRoutingHarnessSnap.harnesses;
  };
  const pool = injectedPool || createProviderPool({
    runtimeKeys: serverRuntimeKeys,
    memory: createExperienceMemory(rootDefault),
  });
  const infinityRouter = createInfinityRouter({
    initialMode: "FREE_LOCK",
    providerPool: pool,
    quotaEngine: pool.quotaEngine || null,
    getHarnesses: getRoutingHarnesses,
  });
  const ollamaConfigPath = path.join(rootDefault, ".jarvis-forge", "ollama-custom.json");
  let ollamaPullState = { status: "idle", model: null, message: "", startedAt: null, finishedAt: null };
  const loadPersistedOllamaConfig = () => {
    try {
      if (!fs.existsSync(ollamaConfigPath)) return;
      const saved = JSON.parse(fs.readFileSync(ollamaConfigPath, "utf8"));
      if (saved && typeof saved === "object" && typeof pool.updateOllamaConfig === "function") {
        pool.updateOllamaConfig(saved);
      }
    } catch { /* ignore invalid file */ }
  };
  const persistOllamaConfig = () => {
    try {
      if (typeof pool.getOllamaConfig !== "function") return;
      const cfg = pool.getOllamaConfig();
      atomicWriteFile(
        ollamaConfigPath,
        JSON.stringify({ endpoint: cfg.endpoint, customModels: cfg.customModels, roleModels: cfg.roleModels }, null, 2) + "\n",
        { mode: 0o600 },
      );
    } catch { /* ignore */ }
  };
  loadPersistedOllamaConfig();
  const buildOllamaStatusPayload = async (forceProbe = false) => {
    if (forceProbe && typeof pool.probeOllama === "function") {
      await pool.probeOllama(true).catch(() => {});
    }
    const cfg = typeof pool.getOllamaConfig === "function"
      ? pool.getOllamaConfig()
      : { endpoint: "http://127.0.0.1:11434", online: false, installedModels: [], customModels: [], roleModels: { architect: "qwen3:8b", developer: "qwen2.5-coder:7b", debugger: "qwen2.5-coder:7b", reviewer: "qwen3:8b" } };
    return { ok: true, ...cfg, pullState: { ...ollamaPullState } };
  };
  const activeRuns = new Map(); // runId -> { controller, pauseRequested, repoRoot }
  const sseClients = new Set(); // { res, runId, keepAlive }
  const writeRuntimeConnectionFile = (actualPort) => {
    if (!runtimeDir || !actualPort) return;
    try {
      atomicWriteFile(
        path.join(runtimeDir, "connection.json"),
        JSON.stringify({ url: `http://${host}:${actualPort}`, port: actualPort, token, pid: process.pid, startedAt: new Date().toISOString() }, null, 2) + "\n",
        { mode: 0o600 },
      );
    } catch { /* ignore transient fs error */ }
  };

  const sharedMemory = createExperienceMemory(rootDefault);
  const etaStore = createBeaconEtaStore(rootDefault);
  const buildBeaconNow = () => {
    const qStatus = nonstopQueue.getStatus();
    const effCostPolicy = infinityRouter.getMode() === "LOCAL_ONLY"
      ? "local_only"
      : (infinityRouter.getMode() === "SUBSCRIPTION"
        ? "subscription_only"
        : (infinityRouter.getMode() === "HYBRID" ? "allow_paid" : "zero_cost"));
    const providersTelemetry = typeof pool.getQuotaTelemetry === "function"
      ? pool.getQuotaTelemetry({ costPolicy: effCostPolicy })
      : [];
    const hud = infinityRouter.buildHudSnapshot({ providersTelemetry });
    const latestRun = [...activeRuns.keys()].length > 0
      ? createForgeStore(rootDefault).loadRun([...activeRuns.keys()][0])
      : null;
    return buildForgeBeaconStatus({
      repoRoot: rootDefault,
      queueStatus: qStatus,
      activeRun: latestRun,
      hudSnapshot: hud,
      etaStore,
    });
  };
  const freeMeshRunner = async ({
    goal,
    worktreePath,
    timeoutMs = 210_000,
    task = null,
    preferredRoleModelPivot = false,
    signal = null,
    onEvent = null,
  }) => {
    try {
      const targetedVerify = task?.verifyTestFile
        ? [{ command: "vitest", args: ["run", "--maxWorkers=1", String(task.verifyTestFile)] }]
        : [];
      const resRun = await executeForgeRun({
        goal,
        repoRoot: worktreePath,
        storageDir: path.join(rootDefault, ".jarvis-forge"),
        targetFiles: Array.isArray(task?.targetFiles) ? task.targetFiles : [],
        providerPool: pool,
        costPolicy: "zero_cost",
        useWorktree: false,
        adaptive: true,
        leanSimple: true,
        protectExistingTests: false,
        preferredProvider: preferredRoleModelPivot ? "nvidia" : null,
        preferredModel: preferredRoleModelPivot ? "nvidia/nemotron-3-ultra-550b-a55b" : null,
        maxIterations: 24,
        maxRepairCycles: 2,
        maxDurationMs: Math.min(240_000, Math.max(30_000, Number(timeoutMs) || 210_000)),
        verifyCommands: targetedVerify,
        signal,
        onEvent: (ev) => onEvent?.(ev),
      });
      const ok = resRun.status === "completed";
      const errText = ok ? "" : String(resRun.finalResult || resRun.pendingDecision?.reason || resRun.status || "Blokada wykonawcy.");
      const quotaExhausted =
        !ok &&
        (resRun.pendingDecision?.kind === "no_free_provider" ||
          /\b429\b|rate[-_ ]?limit|resource_exhausted|no_free_provider|brak dostępnego darmowego|wszyscy kandydaci.*zawiedli/i.test(errText));
      const firstUsed = Array.isArray(resRun.providersUsed) && resRun.providersUsed.length ? String(resRun.providersUsed[0]) : "";
      const usedSlash = firstUsed.indexOf("/");
      const realProvider = resRun._checkpoint?.lastDevProvider || (usedSlash > 0 ? firstUsed.slice(0, usedSlash) : null) || resRun.activeExecutor?.provider || null;
      const realModel = resRun._checkpoint?.lastDevModel || (usedSlash > 0 ? firstUsed.slice(usedSlash + 1) : null) || resRun.activeExecutor?.model || null;
      return {
        ok,
        stdout: resRun.finalResult || "",
        error: errText,
        quotaExhausted,
        provider: realProvider,
        model: realModel,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        ok: false,
        error: msg,
        quotaExhausted: /429|rate.?limit|quota|wszyscy kandydaci|brak dostępnego/i.test(msg),
      };
    }
  };
  const daemon = createBackgroundForgeDaemon({
    defaultRepoRoot: rootDefault,
    getRuntimeKeys: () => serverRuntimeKeys,
    harnessRunner: daemonHarnessRunner,
    freeMeshRunner,
  });
  const nonstopQueue = createNonstopAutonomousQueue({
    repoRoot: rootDefault,
    providerPool: pool,
    memory: sharedMemory,
    etaStore,
    freeMeshRunner,
    hasUserActiveRun: () => activeRuns.size > 0,
    autoStartScheduler: !process.env.VITEST && !injectedPool,
  });

  const broadcastSse = (runId, event, state) => {
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(redactDeep({ event, state }).value)}\n\n`;
    for (const client of [...sseClients]) {
      if (client.runId && client.runId !== runId) continue;
      try {
        if (client.res.writableEnded || client.res.destroyed) {
          clearInterval(client.keepAlive);
          sseClients.delete(client);
          continue;
        }
        client.res.write(payload);
      } catch {
        clearInterval(client.keepAlive);
        sseClients.delete(client);
      }
    }
  };

  const resolveRepoRoot = (requested, { initiatedBy = "user" } = {}) => {
    const candidate = requested ? path.resolve(String(requested)) : rootDefault;
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) {
      throw new Error(`Katalog repozytorium nie istnieje: ${candidate}`);
    }
    if (initiatedBy === "agent") {
      const realDefault = fs.realpathSync(rootDefault);
      const realCandidate = fs.realpathSync(candidate);
      const rel = path.relative(realDefault, realCandidate);
      if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        const err = new Error(
          `Odmowa bezpieczeństwa: agent nie może samodzielnie przełączać repoPath poza domyślne repozytorium ("${rootDefault}").`,
        );
        err.code = "REPO_ESCAPE_BLOCKED";
        throw err;
      }
    }
    return candidate;
  };

  const isAuthorized = (req) => {
    if (!isLoopbackAddress(req.socket?.remoteAddress) || !isAllowedHostHeader(req.headers.host)) return false;
    const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    const headerTok = String(req.headers["x-forge-token"] || "").trim();
    return safeEqual(headerTok, token) || safeEqual(bearer, token);
  };

  const server = http.createServer(async (req, res) => {
    let urlObj;
    try {
      urlObj = new URL(req.url || "/", "http://127.0.0.1");
    } catch {
      sendJson(req, res, 400, { ok: false, error: "Nieprawidłowy adres URL żądania." });
      return;
    }
    const pathname = urlObj.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    if (!isLoopbackAddress(req.socket?.remoteAddress) || !isAllowedHostHeader(req.headers.host)) {
      sendJson(req, res, 403, { ok: false, error: "Dostęp do Jarvis Forge jest ograniczony wyłącznie do lokalnego loopback (127.0.0.1)." });
      return;
    }

    if (req.method === "GET" && pathname === "/api/health") {
      if (runtimeDir && server.listening) {
        const connPath = path.join(runtimeDir, "connection.json");
        if (!fs.existsSync(connPath)) {
          const addr = server.address();
          const curPort = typeof addr === "object" && addr ? addr.port : port;
          writeRuntimeConnectionFile(curPort);
        }
      }
      const store = createForgeStore(rootDefault);
      const mem = createExperienceMemory(rootDefault).getSnapshot();
      sendJson(req, res, 200, {
        ok: true,
        name: "JARVIS Forge",
        version: VERSION,
        defaultRepoRoot: rootDefault,
        hardware: pool.hardware,
        activeRuns: activeRuns.size,
        storedRuns: store.listRuns(50).length,
        lessonsCount: mem.lessons.length,
        decisionsCount: mem.decisions.length,
        factsCount: Array.isArray(mem.facts) ? mem.facts.length : 0,
        fileProfilesCount: mem.fileProfiles ? Object.keys(mem.fileProfiles).length : 0,
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/session") {
      if (!isTrustedSessionRequest(req)) {
        sendJson(req, res, 403, { ok: false, error: "Odmowa sesji — wymagany zaufany lokalny klient (X-Forge-Client)." });
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...corsHeaders(req),
      });
      res.end(JSON.stringify({ ok: true, token, defaultRepoRoot: rootDefault, version: VERSION }));
      return;
    }

    // Wszystkie poniższe trasy wymagają tokenu sesyjnego
    if (!isAuthorized(req)) {
      sendJson(req, res, 401, { ok: false, error: "Wymagany poprawny token X-Forge-Token." });
      return;
    }

    try {
      if (req.method === "GET" && pathname === "/api/providers") {
        const costPolicy = urlObj.searchParams.get("costPolicy") || "zero_cost";
        const probe = urlObj.searchParams.get("probe") !== "0";
        const targetRepo = urlObj.searchParams.get("path") ? resolveRepoRoot(urlObj.searchParams.get("path")) : rootDefault;
        const providers = await pool.getProviderMatrix({
          costPolicy,
          probeLocal: probe,
          memoryOverride: createExperienceMemory(targetRepo),
        });
        sendJson(req, res, 200, { ok: true, hardware: pool.hardware, costPolicy, providers });
        return;
      }

      if (req.method === "POST" && pathname === "/api/providers/status") {
        const body = await readJsonBody(req);
        const costPolicy = String(body.costPolicy || "zero_cost");
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const guardCfg = loadGuardrailConfig(targetRepo);
        const providers = await pool.getProviderMatrix({
          costPolicy,
          repoPrivacyPolicy: String(body.repoPrivacyPolicy || guardCfg.repoPrivacyPolicy || "eea_safe_free"),
          privacyAllowlist: Array.isArray(body.privacyAllowlist) ? body.privacyAllowlist : guardCfg.privacyAllowlist,
          overrideKeys: body.providerKeys || {},
          probeLocal: body.probe !== false,
          memoryOverride: createExperienceMemory(targetRepo),
        });
        sendJson(req, res, 200, { ok: true, hardware: pool.hardware, costPolicy, repoPrivacyPolicy: guardCfg.repoPrivacyPolicy, providers });
        return;
      }

      if (req.method === "POST" && pathname === "/api/providers/save-key") {
        const body = await readJsonBody(req);
        const providerId = String(body.providerId || "").trim().toLowerCase();
        const envName = SAVE_KEY_ENV_MAP[providerId];
        if (!envName) {
          sendJson(req, res, 400, { ok: false, error: `Nieobsługiwany dostawca klucza: ${providerId || "(pusty)"}.` });
          return;
        }
        const rawKey = String(body.apiKey || "").trim();
        if (
          rawKey.length < 10
          || rawKey.length > 512
          || /[\r\n\0]/.test(rawKey)
          || rawKey.startsWith("__jarvis_")
        ) {
          sendJson(req, res, 400, { ok: false, error: "Podaj poprawny klucz API (10–512 znaków, bez spacji sterujących i placeholderów)." });
          return;
        }

        const appendPool = providerId === "nvidia" && body.appendPool === true;
        let nextValue = rawKey;
        if (appendPool) {
          const existingParts = String(serverRuntimeKeys[providerId] || "")
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
          if (!existingParts.includes(rawKey)) existingParts.push(rawKey);
          nextValue = existingParts.join(",");
        }

        const envPath = resolveDotenvPath();
        upsertEnvFileKey(envPath, envName, nextValue);
        serverRuntimeKeys[providerId] = nextValue;
        if (typeof pool.setRuntimeKey === "function") {
          pool.setRuntimeKey(providerId, nextValue);
        }
        cachedRoutingHarnessSnap.at = 0;

        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const guardCfg = loadGuardrailConfig(targetRepo);
        const providers = await pool.getProviderMatrix({
          costPolicy: "zero_cost",
          repoPrivacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
          privacyAllowlist: guardCfg.privacyAllowlist,
          probeLocal: false,
          memoryOverride: createExperienceMemory(targetRepo),
        });
        const harnessSnap = getHarnessesAndAccountsStatus({
          runtimeKeys: serverRuntimeKeys,
          providerMatrix: providers,
          skipVersionProbe: true,
        });
        const poolItems = nextValue.split(",").map((x) => x.trim()).filter(Boolean);
        const maskedHint = rawKey.length >= 10
          ? `${rawKey.slice(0, 4)}…${rawKey.slice(-3)}`
          : "••••";
        sendJson(req, res, 200, {
          ok: true,
          providerId,
          envName,
          keyPoolSize: poolItems.length,
          maskedHint,
          providers,
          accounts: harnessSnap.accounts,
          harnesses: harnessSnap.harnesses,
        });
        return;
      }

      // --- GUARDRAIL PROMPTS & REPO PRIVACY POLICY ---
      if (req.method === "GET" && pathname === "/api/guardrails") {
        const targetRepo = urlObj.searchParams.get("path") ? resolveRepoRoot(urlObj.searchParams.get("path")) : rootDefault;
        sendJson(req, res, 200, { ok: true, repoRoot: targetRepo, config: loadGuardrailConfig(targetRepo) });
        return;
      }

      if (req.method === "POST" && pathname === "/api/guardrails") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const saved = saveGuardrailConfig(targetRepo, {
          rules: body.rules,
          enabledRuleIds: body.enabledRuleIds,
          customPromptText: body.customPromptText,
          repoPrivacyPolicy: body.repoPrivacyPolicy,
          privacyAllowlist: body.privacyAllowlist,
        });
        sendJson(req, res, 200, { ok: true, repoRoot: targetRepo, config: saved });
        return;
      }

      // --- MODEL CATALOG & COMPLEXITY ROUTER (FORGE 10.0) ---
      if (req.method === "GET" && pathname === "/api/daily-improver/status") {
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        sendJson(req, res, 200, getDailyImproverStatus({ repoRoot: targetRepo }));
        return;
      }

      if (req.method === "POST" && pathname === "/api/daily-improver/config") {
        const body = await readJsonBody(req);
        const targetRepo = resolveRepoRoot(body.repoPath || urlObj.searchParams.get("path"));
        sendJson(req, res, 200, updateDailyImproverConfig({ repoRoot: targetRepo, patch: body }));
        return;
      }

      if (req.method === "POST" && pathname === "/api/daily-improver/run") {
        const body = await readJsonBody(req);
        const targetRepo = resolveRepoRoot(body.repoPath || urlObj.searchParams.get("path"));
        const out = await runDailyFreeImprovementCycle({
          repoRoot: targetRepo,
          focus: body.focus || null,
          daemon,
          autoQueueWorktree: body.autoQueueWorktree,
          quiet: true,
        });
        sendJson(req, res, 200, out);
        return;
      }

      // --- NON-STOP 24/7 AUTONOMOUS FREE-TIER QUEUE (0,00 PLN) ---
      if (req.method === "GET" && pathname === "/api/nonstop-queue/status") {
        sendJson(req, res, 200, nonstopQueue.getStatus());
        return;
      }

      if (req.method === "GET" && pathname === "/api/jarvis-sync/status") {
        const nq = nonstopQueue.getStatus();
        sendJson(req, res, 200, { ok: true, liveJarvisSync: nq.liveJarvisSync || null });
        return;
      }

      if (req.method === "GET" && pathname === "/api/harmony/analyze") {
        const relFile = String(urlObj.searchParams.get("file") || "").trim();
        const goal = String(urlObj.searchParams.get("goal") || "").trim();
        const title = String(urlObj.searchParams.get("title") || "").trim();
        const out = analyzeModulePurposeAndFit({
          repoRoot: rootDefault,
          targetFiles: relFile ? [relFile] : [],
          title,
          goal,
        });
        sendJson(req, res, 200, { ok: true, ...out });
        return;
      }

      // --- PROJEKTY, AUTONOMICZNA CHECKLISTA I DZIENNIK POTWIERDZEŃ NADZORCY ---
      if (req.method === "GET" && pathname === "/api/projects") {
        const snap = nonstopQueue.projectsLedger.getProjectsSnapshot({
          queueStatus: nonstopQueue.getStatus(),
          allTasks: nonstopQueue.getAllTasks(),
        });
        sendJson(req, res, 200, snap);
        return;
      }

      if (req.method === "POST" && pathname === "/api/projects") {
        const body = await readJsonBody(req);
        const out = nonstopQueue.projectsLedger.createProject({
          title: body.title,
          descriptionPl: body.descriptionPl,
          checklistItemsInput: body.checklistItems,
          targetFiles: body.targetFiles,
          verifyTestFile: body.verifyTestFile,
          autoEnqueue: body.autoEnqueue !== false,
          enqueueTaskFn: (p) => nonstopQueue.enqueueCustomTask(p),
          queueStatus: nonstopQueue.getStatus(),
        });
        if (out.ok) {
          out.snapshot = nonstopQueue.projectsLedger.getProjectsSnapshot({
            queueStatus: nonstopQueue.getStatus(),
            allTasks: nonstopQueue.getAllTasks(),
          });
        }
        sendJson(req, res, out.ok ? 201 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/projects/item") {
        const body = await readJsonBody(req);
        const out = nonstopQueue.projectsLedger.addChecklistItem({
          projectId: body.projectId,
          titlePl: body.titlePl,
          kind: body.kind,
          prompt: body.prompt,
          targetFiles: body.targetFiles,
          verifyTestFile: body.verifyTestFile,
          autoEnqueue: body.autoEnqueue !== false,
          enqueueTaskFn: (p) => nonstopQueue.enqueueCustomTask(p),
          queueStatus: nonstopQueue.getStatus(),
        });
        if (out.ok) {
          out.snapshot = nonstopQueue.projectsLedger.getProjectsSnapshot({
            queueStatus: nonstopQueue.getStatus(),
            allTasks: nonstopQueue.getAllTasks(),
          });
        }
        sendJson(req, res, out.ok ? 201 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/projects/verify") {
        const body = await readJsonBody(req);
        const out = await nonstopQueue.projectsLedger.runControllingAgentVerification({
          projectId: body.projectId || null,
          providerPool: pool,
          queueStatus: nonstopQueue.getStatus(),
          allTasks: nonstopQueue.getAllTasks(),
          runVitestProbe: body.runVitestProbe !== false,
        });
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/projects/notebook") {
        const body = await readJsonBody(req);
        const out = nonstopQueue.projectsLedger.updateNotebook({
          projectId: body.projectId,
          itemId: body.itemId || null,
          whatPl: body.whatPl,
          whereFiles: body.whereFiles,
          whereSymbols: body.whereSymbols,
          howItWorksPl: body.howItWorksPl,
          doNotRebuildPl: body.doNotRebuildPl,
          userNotesPl: body.userNotesPl,
          supervisorNotesPl: body.supervisorNotesPl,
          updatedBy: body.updatedBy === "supervisor" ? "supervisor" : "user",
        });
        if (out.ok) {
          out.snapshot = nonstopQueue.projectsLedger.getProjectsSnapshot({
            queueStatus: nonstopQueue.getStatus(),
            allTasks: nonstopQueue.getAllTasks(),
          });
        }
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "GET" && pathname === "/api/projects/already-built") {
        sendJson(req, res, 200, {
          ok: true,
          registry: nonstopQueue.projectsLedger.getAlreadyBuiltRegistry(),
          briefText: nonstopQueue.projectsLedger.buildSupervisorKnowledgeBrief({ maxChars: 3200 }),
        });
        return;
      }

      // --- SŁABE PUNKTY, ŁĄCZENIE FAKTÓW I POTOK POMYSŁÓW FORGE -> JARVIS ---
      if (req.method === "GET" && pathname === "/api/weak-points") {
        sendJson(req, res, 200, nonstopQueue.weakPointsEngine.getSnapshot());
        return;
      }

      if (req.method === "POST" && pathname === "/api/weak-points/analyze") {
        const out = await nonstopQueue.weakPointsEngine.runDeepWeakPointAndFactScan({
          providerPool: pool,
          existingTasks: nonstopQueue.getAllTasks(),
          enqueueTaskFn: (p) => nonstopQueue.enqueueCustomTask(p),
        });
        sendJson(req, res, out.ok ? 200 : 500, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/weak-points/propose") {
        const body = await readJsonBody(req);
        const out = nonstopQueue.weakPointsEngine.registerAndMaybeEnqueueIdea({
          candidate: {
            titlePl: body.titlePl || body.title,
            rationalePl: body.rationalePl || body.rationale,
            prompt: body.prompt || body.rationalePl || body.titlePl,
            targetFiles: Array.isArray(body.targetFiles) ? body.targetFiles : [],
            verifyTestFile: body.verifyTestFile || "",
          },
          originKind: "user",
          enqueueTaskFn: (p) => nonstopQueue.enqueueCustomTask(p),
          existingTasks: nonstopQueue.getAllTasks(),
          forceAutoEnqueue: typeof body.autoEnqueue === "boolean" ? body.autoEnqueue : null,
        });
        sendJson(req, res, 200, { ...out, snapshot: nonstopQueue.weakPointsEngine.getSnapshot() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/weak-points/config") {
        const body = await readJsonBody(req);
        const snap = nonstopQueue.weakPointsEngine.updateConfig({
          autoEnqueueVerified: typeof body.autoEnqueueVerified === "boolean" ? body.autoEnqueueVerified : undefined,
          maxAutoQueuedPending: body.maxAutoQueuedPending,
        });
        sendJson(req, res, 200, snap);
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/config") {
        const body = await readJsonBody(req);
        const st = nonstopQueue.updateConfig({
          enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
          autoApplyVerified: typeof body.autoApplyVerified === "boolean" ? body.autoApplyVerified : undefined,
          autoCommitVerified: typeof body.autoCommitVerified === "boolean" ? body.autoCommitVerified : undefined,
          pauseBetweenTasksSec: body.pauseBetweenTasksSec,
        });
        sendJson(req, res, 200, st);
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/enqueue") {
        const body = await readJsonBody(req);
        const resEnq = nonstopQueue.enqueueCustomTask({
          title: String(body.title || ""),
          prompt: String(body.prompt || ""),
          category: body.category ? String(body.category) : "custom",
          targetFiles: Array.isArray(body.targetFiles) ? body.targetFiles : [],
          verifyTestFile: body.verifyTestFile ? String(body.verifyTestFile) : "",
          priorityFront: body.priorityFront === true,
          allowDuplicate: body.allowDuplicate === true,
        });
        sendJson(req, res, resEnq.ok ? 201 : (resEnq.duplicateBlocked ? 409 : 400), resEnq);
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/task-notebook") {
        const body = await readJsonBody(req);
        const out = nonstopQueue.updateTaskNotebook({
          taskId: body.taskId,
          whatPl: body.whatPl,
          whereFiles: body.whereFiles,
          howItWorksPl: body.howItWorksPl,
          userNotesPl: body.userNotesPl,
          supervisorNotesPl: body.supervisorNotesPl,
          updatedBy: body.updatedBy === "supervisor" ? "supervisor" : "user",
        });
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/tick") {
        const out = await nonstopQueue.runTick({ force: false });
        sendJson(req, res, 200, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/reset-task") {
        const body = await readJsonBody(req);
        sendJson(req, res, 200, nonstopQueue.resetTask(String(body.taskId || "")));
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/reset-skipped") {
        sendJson(req, res, 200, nonstopQueue.resetSkippedTasks());
        return;
      }

      if (req.method === "POST" && pathname === "/api/nonstop-queue/reset-breaker") {
        sendJson(req, res, 200, nonstopQueue.resetSafetyBreaker());
        return;
      }

      // --- LISTA ZADAŃ / BACKLOG (3 POZIOMY: DARMOWE AI 0 ZŁ · CLAUDE/CODEX · ANTIGRAVITY) ---
      if (req.method === "GET" && pathname === "/api/backlog") {
        const snap = nonstopQueue.getBacklogSnapshot({
          category: urlObj.searchParams.get("category") || "",
          tier: urlObj.searchParams.get("tier") || "",
          status: urlObj.searchParams.get("status") || "",
          search: urlObj.searchParams.get("q") || "",
        });
        sendJson(req, res, 200, snap);
        return;
      }

      if (req.method === "GET" && pathname === "/api/backlog/brief") {
        const taskId = urlObj.searchParams.get("taskId") || "";
        const agent = urlObj.searchParams.get("agent") || "";
        const out = nonstopQueue.getTaskBrief(taskId, agent);
        sendJson(req, res, out.ok ? 200 : 404, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/backlog/task") {
        const body = await readJsonBody(req);
        const resEnq = nonstopQueue.enqueueCustomTask({
          title: String(body.title || ""),
          prompt: String(body.prompt || body.title || ""),
          category: body.category ? String(body.category) : "custom",
          tier: body.tier ? String(body.tier) : "",
          assignedAgent: body.assignedAgent ? String(body.assignedAgent) : "",
          targetFiles: Array.isArray(body.targetFiles) ? body.targetFiles : [],
          verifyTestFile: body.verifyTestFile ? String(body.verifyTestFile) : "",
          priorityFront: body.priorityFront !== false,
          allowDuplicate: body.allowDuplicate === true,
        });
        sendJson(req, res, resEnq.ok ? 201 : (resEnq.duplicateBlocked ? 409 : 400), resEnq);
        return;
      }

      if (req.method === "POST" && pathname === "/api/backlog/task/action") {
        const body = await readJsonBody(req);
        const taskId = String(body.taskId || "").trim();
        const action = String(body.action || "").trim();
        if (!taskId || !action) {
          sendJson(req, res, 400, { ok: false, error: "Wymagane taskId oraz action." });
          return;
        }
        if (action === "claim") {
          const out = nonstopQueue.updateTaskMeta(taskId, { claimedBy: String(body.agent || "antigravity") });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "unclaim") {
          const out = nonstopQueue.updateTaskMeta(taskId, { claimedBy: null });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "complete") {
          const out = nonstopQueue.updateTaskMeta(taskId, {
            status: "COMPLETED",
            completedBy: String(body.agent || "owner"),
            summary: body.summary ? String(body.summary) : undefined,
            commitSha: body.commitSha ? String(body.commitSha) : undefined,
          });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "reset") {
          const out = nonstopQueue.updateTaskMeta(taskId, { status: "PENDING" });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "promote_top") {
          const out = nonstopQueue.updateTaskMeta(taskId, { priorityFront: true });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "set_tier") {
          const out = nonstopQueue.updateTaskMeta(taskId, {
            tier: String(body.tier || "cli_agent"),
            assignedAgent: body.agent ? String(body.agent) : undefined,
          });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "set_category") {
          const out = nonstopQueue.updateTaskMeta(taskId, { category: String(body.category || "custom") });
          sendJson(req, res, out.ok ? 200 : 404, out);
          return;
        }
        if (action === "run_now_free") {
          const out = await nonstopQueue.runSingleTaskNow(taskId);
          sendJson(req, res, out.ok ? 200 : 400, out);
          return;
        }
        if (action === "dispatch_cli") {
          const harnessId = String(body.harnessId || "claude_code").trim();
          const briefRes = nonstopQueue.getTaskBrief(taskId, harnessId);
          if (!briefRes.ok) {
            sendJson(req, res, 404, briefRes);
            return;
          }
          nonstopQueue.updateTaskMeta(taskId, { claimedBy: harnessId, status: "RUNNING" });
          const startedAt = Date.now();
          let runRes;
          try {
            runRes = await runCliHarness({
              harnessId,
              prompt: briefRes.brief,
              repoRoot: rootDefault,
              mode: "write",
              effort: String(body.effort || "medium"),
              isolateInWorktree: true,
              runtimeKeys: serverRuntimeKeys,
              timeoutMs: Number(body.timeoutMs) || 180_000,
            });
          } catch (err) {
            runRes = { ok: false, error: err instanceof Error ? err.message : String(err) };
          }
          const durationMs = Date.now() - startedAt;
          const ok = runRes && runRes.ok !== false;
          nonstopQueue.updateTaskMeta(taskId, {
            claimedBy: null,
            status: ok ? "READY_TO_APPLY" : "PENDING",
            summary: ok
              ? `Uruchomiono ${harnessId} (${Math.round(durationMs / 1000)} s) — sprawdź wynik w izolowanym worktree.`
              : `Błąd ${harnessId}: ${String(runRes?.error || "niepowodzenie").slice(0, 220)}`,
          });
          sendJson(req, res, ok ? 200 : 500, {
            ok,
            taskId,
            harnessId,
            durationMs,
            result: runRes,
          });
          return;
        }
        sendJson(req, res, 400, { ok: false, error: `Nieznana akcja backlog: ${action}` });
        return;
      }

      // --- KARTY ZMIAN I POCZEKALNIA (ETAP 3) ---
      if (req.method === "GET" && pathname === "/api/changes") {
        sendJson(req, res, 200, nonstopQueue.listChangeCards());
        return;
      }

      if (req.method === "POST" && pathname === "/api/changes/apply") {
        const body = await readJsonBody(req);
        const out = await nonstopQueue.applyChangeCard(String(body.taskId || ""));
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/changes/discard") {
        const body = await readJsonBody(req);
        const out = nonstopQueue.discardChangeCard(String(body.taskId || ""));
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/changes/revert") {
        const body = await readJsonBody(req);
        const sha = String(body.sha || "").trim();
        const taskId = String(body.taskId || "").trim();
        if (sha) {
          const rev = safeRevertForgeCommit(rootDefault, sha);
          if (!rev.ok) {
            sendJson(req, res, 400, rev);
            return;
          }
        }
        const out = nonstopQueue.markChangeReverted(taskId, sha || null);
        sendJson(req, res, 200, out);
        return;
      }

      // --- DARMOWY TEST WSZYSTKICH POŁĄCZEŃ (0,00 PLN) ---
      if (req.method === "POST" && pathname === "/api/quota/ping-all") {
        const results = [];
        const oll = await pool.probeOllama(true).catch(() => ({ online: false, models: [] }));
        results.push({
          id: "ollama",
          label: "Twój komputer (Ollama)",
          ok: Boolean(oll.online && (oll.models || []).length > 0),
          detailPl: oll.online ? `Działa (${(oll.models || []).length} modeli, 0,00 zł)` : "Niedostępna",
        });
        const matrix = await pool.getProviderMatrix({ costPolicy: "zero_cost", probeLocal: false }).catch(() => []);
        for (const p of matrix) {
          if (p.id === "ollama" || p.deprecated) continue;
          results.push({
            id: p.id,
            label: p.label,
            ok: p.status === "ready",
            detailPl: p.status === "ready" ? "Gotowy (klucz obecny, 0,00 zł)" : (p.status === "not_configured" ? "Niepodłączony (brak klucza)" : p.statusReason || p.status),
          });
        }
        sendJson(req, res, 200, { ok: true, results, checkedAt: new Date().toISOString() });
        return;
      }

      // --- MODEL NADZORUJĄCY (OBSERVER / CRITIC) & PAMIĘĆ KOGNITYWNA ---
      if (req.method === "GET" && pathname === "/api/supervisor/status") {
        const snap = createExperienceMemory(rootDefault).getSnapshot();
        const nq = nonstopQueue.getStatus();
        sendJson(req, res, 200, {
          ok: true,
          lastSupervisorReport: nq.lastSupervisorReport || null,
          cognitiveStats: snap.cognitiveStats || nq.cognitiveStats,
          facts: (snap.facts || []).slice(0, 20),
          supervisorInsights: (snap.supervisorInsights || []).slice(0, 12),
          quotaTelemetry: nq.quotaTelemetry || [],
          digestPath: ".jarvis-forge/FORGE_COGNITIVE_MEMORY.md",
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/supervisor/observe") {
        const out = await nonstopQueue.runSupervisorObserve();
        sendJson(req, res, out.ok ? 200 : 500, out);
        return;
      }

      // --- WATCHDOG SAMONAPRAWY, RENTGEN ZMIAN (X-RAY) & WEHIKUŁ CZASU GIT ---
      if (req.method === "POST" && pathname === "/api/nonstop-queue/self-heal") {
        const out = await nonstopQueue.runSelfHealNow();
        sendJson(req, res, 200, out);
        return;
      }

      if (req.method === "GET" && pathname === "/api/forge/recent-commits") {
        const limit = Math.max(1, Math.min(20, Number(urlObj.searchParams.get("limit")) || 8));
        const commits = inspectRecentForgeCommits(rootDefault, limit);
        sendJson(req, res, 200, { ok: true, commits });
        return;
      }

      if (req.method === "POST" && pathname === "/api/forge/revert-commit") {
        const body = await readJsonBody(req);
        const out = safeRevertForgeCommit(rootDefault, String(body.sha || ""));
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "GET" && pathname === "/api/router/apex-preview") {
        const goal = String(urlObj.searchParams.get("goal") || "");
        const mode = String(urlObj.searchParams.get("mode") || "ultra_codex");
        const cap = Number(urlObj.searchParams.get("budgetCapUsd") || 2.0);
        const preview = resolveApexFrontierCascade({ goal, mode, sessionBudgetCapUsd: cap });
        sendJson(req, res, 200, preview);
        return;
      }

      // --- WŁASNE MODELE OLLAMA (LOKALNE / LAN · 0,00 PLN) ---
      if (req.method === "GET" && pathname === "/api/ollama/models") {
        const forceProbe = urlObj.searchParams.get("probe") !== "0";
        sendJson(req, res, 200, await buildOllamaStatusPayload(forceProbe));
        return;
      }

      if (req.method === "POST" && pathname === "/api/ollama/config") {
        const body = await readJsonBody(req);
        if (typeof pool.updateOllamaConfig !== "function") {
          sendJson(req, res, 400, { ok: false, error: "Aktywna pula providerów nie obsługuje dynamicznej konfiguracji Ollama." });
          return;
        }
        const upd = pool.updateOllamaConfig({
          endpoint: body.endpoint,
          customModels: Array.isArray(body.customModels) ? body.customModels : undefined,
          addModel: body.addModel ? String(body.addModel) : undefined,
          removeModel: body.removeModel ? String(body.removeModel) : undefined,
          activeModel: body.activeModel ? String(body.activeModel) : undefined,
          roleModels: body.roleModels && typeof body.roleModels === "object" ? body.roleModels : undefined,
        });
        if (!upd.ok) {
          sendJson(req, res, 400, upd);
          return;
        }
        persistOllamaConfig();
        sendJson(req, res, 200, await buildOllamaStatusPayload(body.endpoint !== undefined));
        return;
      }

      if (req.method === "POST" && pathname === "/api/ollama/pull") {
        const body = await readJsonBody(req);
        const model = String(body.model || "").trim();
        if (!/^[A-Za-z0-9._:/-]{2,120}$/.test(model)) {
          sendJson(req, res, 400, { ok: false, error: "Nieprawidłowa nazwa modelu Ollama (np. qwen2.5-coder:7b)." });
          return;
        }
        if (ollamaPullState.status === "pulling") {
          sendJson(req, res, 409, { ok: false, error: `Trwa już pobieranie modelu ${ollamaPullState.model}.`, pullState: ollamaPullState });
          return;
        }
        const cfg = typeof pool.getOllamaConfig === "function" ? pool.getOllamaConfig() : { endpoint: "http://127.0.0.1:11434" };
        const endpoint = String(cfg.endpoint || "http://127.0.0.1:11434").replace(/\/+$/, "");
        ollamaPullState = {
          status: "pulling",
          model,
          message: `Pobieranie modelu ${model} z ${endpoint}…`,
          startedAt: new Date().toISOString(),
          finishedAt: null,
        };
        if (typeof pool.updateOllamaConfig === "function") {
          pool.updateOllamaConfig({ addModel: model });
          persistOllamaConfig();
        }
        void (async () => {
          try {
            const resp = await fetch(`${endpoint}/api/pull`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: model, stream: false }),
              signal: AbortSignal.timeout(15 * 60_000),
            });
            if (!resp.ok) {
              const txt = await resp.text().catch(() => "");
              throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 180)}`);
            }
            ollamaPullState = {
              ...ollamaPullState,
              status: "done",
              message: `Model ${model} został pobrany i dodany do puli Ollama.`,
              finishedAt: new Date().toISOString(),
            };
            if (typeof pool.probeOllama === "function") await pool.probeOllama(true).catch(() => {});
          } catch (httpErr) {
            const isLocal = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(endpoint);
            if (!isLocal) {
              ollamaPullState = {
                ...ollamaPullState,
                status: "error",
                message: `Nie udało się pobrać ${model}: ${httpErr instanceof Error ? httpErr.message : String(httpErr)}`,
                finishedAt: new Date().toISOString(),
              };
              return;
            }
            await new Promise((resolve) => {
              const child = spawn("ollama", ["pull", model], {
                shell: false,
                env: sanitizeChildEnv(process.env),
                stdio: ["ignore", "pipe", "pipe"],
                windowsHide: true,
              });
              let errBuf = "";
              child.stderr?.on("data", (c) => { errBuf = (errBuf + c.toString("utf8")).slice(-400); });
              child.on("error", (spawnErr) => {
                ollamaPullState = {
                  ...ollamaPullState,
                  status: "error",
                  message: `Błąd uruchamiania ollama pull: ${spawnErr.message}`,
                  finishedAt: new Date().toISOString(),
                };
                resolve();
              });
              child.on("close", async (code) => {
                if (code === 0) {
                  ollamaPullState = {
                    ...ollamaPullState,
                    status: "done",
                    message: `Model ${model} został pobrany lokalnie.`,
                    finishedAt: new Date().toISOString(),
                  };
                  if (typeof pool.probeOllama === "function") await pool.probeOllama(true).catch(() => {});
                } else {
                  ollamaPullState = {
                    ...ollamaPullState,
                    status: "error",
                    message: `ollama pull zakończyło się błędem (${code}): ${errBuf.trim() || httpErr.message}`,
                    finishedAt: new Date().toISOString(),
                  };
                }
                resolve();
              });
            });
          }
        })();
        sendJson(req, res, 202, { ok: true, pullState: ollamaPullState, state: await buildOllamaStatusPayload(false) });
        return;
      }

      if (req.method === "GET" && pathname === "/api/models/catalog") {
        sendJson(req, res, 200, { ok: true, catalog: FORGE_MODEL_CATALOG });
        return;
      }

      if (req.method === "POST" && pathname === "/api/models/route") {
        const body = await readJsonBody(req);
        const goal = String(body.goal || "").trim();
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const guardCfg = loadGuardrailConfig(targetRepo);
        const harnessesList = getRoutingHarnesses();
        const providers = await pool.getProviderMatrix({
          costPolicy: "zero_cost",
          repoPrivacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
          privacyAllowlist: guardCfg.privacyAllowlist,
          probeLocal: false,
          memoryOverride: createExperienceMemory(targetRepo),
        }).catch(() => []);
        let repoIndex = null;
        try {
          repoIndex = scanRepository(targetRepo);
        } catch {
          repoIndex = null;
        }
        const routed = routeForgeModelByComplexity({
          goal,
          preferZeroCost: body.preferZeroCost === true,
          repoPrivacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
          harnessesStatus: harnessesList,
          providersStatus: providers,
          repoIndex,
          memory: createExperienceMemory(targetRepo),
        });
        sendJson(req, res, 200, routed);
        return;
      }

      // --- BACKGROUND WORKTREE DAEMON ---
      if (req.method === "GET" && pathname === "/api/daemon/jobs") {
        sendJson(req, res, 200, { ok: true, jobs: daemon.listJobs() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/daemon/enqueue") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const rawEngine = String(body.engine || "auto").trim();
        let resolvedEngine = rawEngine;
        let resolvedAgyModel = body.agyModel ? String(body.agyModel) : undefined;
        let routedReason = "";
        let routedMeta = null;
        let fallbackEngines = Array.isArray(body.fallbackEngines) ? body.fallbackEngines : undefined;
        if (!rawEngine || rawEngine === "auto") {
          const guardCfg = loadGuardrailConfig(targetRepo);
          const routed = routeForgeModelByComplexity({
            goal: String(body.goal || ""),
            preferZeroCost: body.preferZeroCost === true,
            repoPrivacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
            harnessesStatus: getRoutingHarnesses(),
          });
          resolvedEngine = routed.daemonRecommendedEngine;
          resolvedAgyModel = routed.recommended.agyModel || undefined;
          routedReason = routed.recommended.reasonPl;
          routedMeta = routed.recommended;
          if (!fallbackEngines) fallbackEngines = routed.fallbackChain;
        }
        const resEnq = daemon.enqueue({
          goal: String(body.goal || ""),
          engine: resolvedEngine,
          agyModel: resolvedAgyModel,
          routedReason,
          fallbackEngines,
          repoRoot: targetRepo,
          effort: String(body.effort || "medium"),
          timeoutMs: Number(body.timeoutMs) || 180_000,
        });
        sendJson(req, res, resEnq.ok ? 202 : 400, routedMeta ? { ...resEnq, routed: routedMeta } : resEnq);
        return;
      }

      const daemonActionMatch = pathname.match(/^\/api\/daemon\/jobs\/([A-Za-z0-9._-]+)\/(apply|discard)$/);
      if (daemonActionMatch && req.method === "POST") {
        const [, jobId, action] = daemonActionMatch;
        const resAct = action === "apply" ? daemon.applyJob(jobId) : daemon.discardJob(jobId);
        sendJson(req, res, resAct.ok ? 200 : 400, resAct);
        return;
      }

      // --- UNIVERSAL CLI CODING HARNESSES & ACCOUNT MATRIX ---
      if (req.method === "GET" && pathname === "/api/harnesses/status") {
        const targetRepo = urlObj.searchParams.get("path") ? resolveRepoRoot(urlObj.searchParams.get("path")) : rootDefault;
        const providerMatrix = await pool.getProviderMatrix({
          costPolicy: "zero_cost",
          probeLocal: false,
          memoryOverride: createExperienceMemory(targetRepo),
        });
        const snap = getHarnessesAndAccountsStatus({ runtimeKeys: serverRuntimeKeys, providerMatrix });
        sendJson(req, res, 200, snap);
        return;
      }

      if (req.method === "POST" && pathname === "/api/harnesses/status") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const mergedKeys = { ...serverRuntimeKeys, ...(body.providerKeys || {}) };
        const providerMatrix = await pool.getProviderMatrix({
          costPolicy: "zero_cost",
          overrideKeys: body.providerKeys || {},
          probeLocal: body.probe === true,
          memoryOverride: createExperienceMemory(targetRepo),
        });
        const snap = getHarnessesAndAccountsStatus({ runtimeKeys: mergedKeys, providerMatrix });
        sendJson(req, res, 200, snap);
        return;
      }

      if (req.method === "POST" && pathname === "/api/harnesses/run") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const mergedKeys = { ...serverRuntimeKeys, ...(body.providerKeys || {}) };
        const result = await runCliHarness({
          harnessId: String(body.harnessId || ""),
          harnessIds: Array.isArray(body.harnessIds) ? body.harnessIds : undefined,
          prompt: String(body.prompt || ""),
          repoRoot: targetRepo,
          mode: String(body.mode || "read_only"),
          effort: String(body.effort || "medium"),
          sandbox: body.sandbox ? String(body.sandbox) : undefined,
          agyModel: body.agyModel ? String(body.agyModel) : undefined,
          isolateInWorktree: body.isolateInWorktree !== false,
          runtimeKeys: mergedKeys,
          timeoutMs: Number(body.timeoutMs) || 120_000,
        });
        sendJson(req, res, result.ok === false && /Nieznany|Niedozwolony/.test(String(result.error || "")) ? 400 : 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/harnesses/login") {
        const body = await readJsonBody(req);
        const result = launchInteractiveHarnessLogin({ harnessId: String(body.harnessId || "") });
        sendJson(req, res, result.ok ? 200 : 400, result);
        return;
      }

      if (req.method === "GET" && pathname === "/api/repo/inspect") {
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        const query = urlObj.searchParams.get("query") || "";
        const idx = scanRepository(targetRepo);
        const map = buildRepoMap(idx, { query, maxChars: 4500 });
        sendJson(req, res, 200, {
          ok: true,
          repoRoot: targetRepo,
          profile: idx.profile,
          totalFiles: idx.totalFiles,
          edgeCount: idx.edgeCount,
          coreModules: idx.coreModules,
          repoMap: map.text,
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/memory") {
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        const mem = createExperienceMemory(targetRepo);
        sendJson(req, res, 200, { ok: true, repoRoot: targetRepo, memory: mem.getSnapshot() });
        return;
      }

      // --- OMEGA 2147: NEURAL FUEL QUOTA HUD, INFINITY ROUTER & SECOND BRAIN FTS5 ---
      if (req.method === "GET" && pathname === "/api/quota/hud") {
        const targetRepo = urlObj.searchParams.get("path") ? resolveRepoRoot(urlObj.searchParams.get("path")) : rootDefault;
        const guardCfg = loadGuardrailConfig(targetRepo);
        const effCostPolicy = infinityRouter.getMode() === "LOCAL_ONLY"
          ? "local_only"
          : (infinityRouter.getMode() === "SUBSCRIPTION"
            ? "subscription_only"
            : (infinityRouter.getMode() === "HYBRID" ? "allow_paid" : "zero_cost"));
        const providersTelemetry = typeof pool.getQuotaTelemetry === "function"
          ? pool.getQuotaTelemetry({
            costPolicy: effCostPolicy,
            repoPrivacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
            privacyAllowlist: guardCfg.privacyAllowlist,
          })
          : [];
        const bwrap = probeBubblewrapSupport();
        const hud = infinityRouter.buildHudSnapshot({
          providersTelemetry,
          privacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
          sandboxStatus: {
            supported: bwrap.supported,
            mode: bwrap.supported ? "bwrap_isolated" : "policy_only_degraded",
            reason: bwrap.reason,
          },
        });
        sendJson(req, res, 200, hud);
        return;
      }

      if (req.method === "POST" && pathname === "/api/quota/mode") {
        const body = await readJsonBody(req);
        const out = infinityRouter.setMode(body.mode);
        sendJson(req, res, out.ok ? 200 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/quota/provider-toggle") {
        const body = await readJsonBody(req);
        const pid = String(body.providerId || "").trim().toLowerCase();
        if (!pid || typeof pool.setProviderToggle !== "function") {
          sendJson(req, res, 400, { ok: false, error: "Brak providerId lub nieobsługiwany silnik limitów." });
          return;
        }
        const upd = pool.setProviderToggle(pid, {
          enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
          pinned: typeof body.pinned === "boolean" ? body.pinned : undefined,
        });
        sendJson(req, res, 200, { ok: true, ...upd });
        return;
      }

      if (req.method === "POST" && pathname === "/api/quota/preflight") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const guardCfg = loadGuardrailConfig(targetRepo);
        const providersTelemetry = typeof pool.getQuotaTelemetry === "function"
          ? pool.getQuotaTelemetry({
            costPolicy: infinityRouter.getMode() === "LOCAL_ONLY" ? "local_only" : (infinityRouter.getMode() === "HYBRID" ? "allow_paid" : "zero_cost"),
            repoPrivacyPolicy: guardCfg.repoPrivacyPolicy || "eea_safe_free",
          })
          : [];
        const estimate = typeof pool.estimateMissionPreFlight === "function"
          ? pool.estimateMissionPreFlight({
            goal: String(body.goal || ""),
            targetFilesCount: Number(body.targetFilesCount) || 1,
            difficultyScore: Number(body.difficultyScore) || 45,
            infinityMode: infinityRouter.getMode(),
            providersTelemetry,
          })
          : { ok: false, error: "Brak estymatora Pre-Flight." };
        sendJson(req, res, 200, estimate);
        return;
      }

      if (req.method === "GET" && pathname === "/api/status/now") {
        sendJson(req, res, 200, { ok: true, ...buildBeaconNow() });
        return;
      }

      if (req.method === "GET" && pathname === "/api/status/stream") {
        if (sseClients.size >= MAX_SSE_CLIENTS) {
          res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "5", ...corsHeaders(req) });
          res.end(JSON.stringify({ ok: false, error: "Przekroczono limit równoległych strumieni SSE." }));
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          ...corsHeaders(req),
        });
        const writeBeacon = () => {
          if (res.writableEnded || res.destroyed) return;
          try {
            res.write(`event: beacon\ndata: ${JSON.stringify(redactDeep(buildBeaconNow()).value)}\n\n`);
          } catch { /* ignore */ }
        };
        writeBeacon();
        const beaconTimer = setInterval(writeBeacon, 2000);
        const client = { res, runId: "__beacon__", keepAlive: beaconTimer };
        sseClients.add(client);
        const cleanup = () => { clearInterval(beaconTimer); sseClients.delete(client); };
        req.on("close", cleanup);
        res.on("close", cleanup);
        res.on("error", cleanup);
        return;
      }

      if (req.method === "GET" && pathname === "/api/memory/entries") {
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        const mem = createExperienceMemory(targetRepo);
        const entries = mem.listEntries({
          kind: urlObj.searchParams.get("kind") || null,
          privacy: urlObj.searchParams.get("privacy") || null,
          query: urlObj.searchParams.get("query") || "",
          limit: Number(urlObj.searchParams.get("limit")) || 50,
        });
        sendJson(req, res, 200, { ok: true, ftsKind: mem.ftsKind || "none", entries });
        return;
      }

      if (req.method === "POST" && pathname === "/api/memory/entries") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const mem = createExperienceMemory(targetRepo);
        const out = mem.upsertCustomEntry({
          id: body.id || null,
          kind: body.kind || "note",
          title: body.title || "",
          body: body.body || "",
          files: Array.isArray(body.files) ? body.files : [],
          privacy: body.privacy || "repo_local",
        });
        sendJson(req, res, out.ok ? 201 : 400, out);
        return;
      }

      if (req.method === "POST" && pathname === "/api/memory/delete") {
        const body = await readJsonBody(req);
        const targetRepo = body.repoPath ? resolveRepoRoot(body.repoPath) : rootDefault;
        const mem = createExperienceMemory(targetRepo);
        const out = mem.deleteEntry(String(body.id || ""));
        sendJson(req, res, 200, out);
        return;
      }

      if (req.method === "GET" && pathname === "/api/memory/export") {
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        const mem = createExperienceMemory(targetRepo);
        const includePrivate = urlObj.searchParams.get("includePrivate") === "1";
        sendJson(req, res, 200, { ok: true, bundle: mem.exportBundle({ includePrivate }) });
        return;
      }

      if (req.method === "GET" && pathname === "/api/budget/modal") {
        const status = verifyModalPromoStatus();
        sendJson(req, res, 200, { ok: true, modalPromoStatus: status });
        return;
      }

      if (req.method === "GET" && pathname === "/api/runs") {
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        const store = createForgeStore(targetRepo);
        sendJson(req, res, 200, { ok: true, repoRoot: targetRepo, runs: store.listRuns(30) });
        return;
      }

      // --- AUTOPILOT ORCHESTRATOR (ZERO-CONFIG UNIFIED EXECUTION) ---
      if (req.method === "POST" && pathname === "/api/autopilot/plan") {
        const body = await readJsonBody(req);
        const goal = String(body.goal || "").trim();
        if (!goal) {
          sendJson(req, res, 400, { ok: false, error: "Podaj cel zadania (pole 'goal')." });
          return;
        }
        const initiatedBy = body.initiatedBy === "agent" ? "agent" : "user";
        const targetRepo = resolveRepoRoot(body.repoPath, { initiatedBy });
        const plan = await planAutopilotMission({
          goal,
          repoRoot: targetRepo,
          providerPool: pool,
          costPolicy: String(body.costPolicy || "zero_cost"),
          promoBudget: body.promoBudget || null,
          overrideKeys: body.providerKeys || {},
          allowCompetitive: body.allowCompetitive === true,
          approvals: body.approvals || {},
          initiatedBy,
          userApprovedPaid: body.userApprovedPaid === true,
          maxDurationMs: body.maxDurationMs ? Number(body.maxDurationMs) : null,
          maxIterations: body.maxIterations ? Number(body.maxIterations) : null,
          maxRepairCycles: body.maxRepairCycles ? Number(body.maxRepairCycles) : null,
          useWorktree: typeof body.useWorktree === "boolean" ? body.useWorktree : null,
          verifyCommands: Array.isArray(body.verifyCommands) ? body.verifyCommands : null,
          probeLocal: body.probe !== false,
        });
        sendJson(req, res, 200, { ok: true, plan });
        return;
      }

      if (req.method === "POST" && pathname === "/api/autopilot/run") {
        const body = await readJsonBody(req);
        const goal = String(body.goal || "").trim();
        if (!goal) {
          sendJson(req, res, 400, { ok: false, error: "Podaj cel zadania (pole 'goal')." });
          return;
        }
        const initiatedBy = body.initiatedBy === "agent" ? "agent" : "user";
        const targetRepo = resolveRepoRoot(body.repoPath, { initiatedBy });
        const requestedPolicy = String(body.costPolicy || "zero_cost");
        const policyCheck = enforceBudgetPolicyGuard({
          requestedPolicy,
          requestedPromoBudget: body.promoBudget || null,
          initiatedBy,
          userApprovedPaid: body.userApprovedPaid === true,
        });

        // Ochrona współbieżności na tym samym repo bez izolacji worktree (także w katalogach bez .git)
        const hasGitDir = fs.existsSync(path.join(targetRepo, ".git"));
        const effectiveUseWorktree = body.useWorktree === true ? hasGitDir : (body.useWorktree !== false && hasGitDir);
        if (!effectiveUseWorktree) {
          const conflicting = [...activeRuns.entries()].find(([, meta]) => meta.repoRoot === targetRepo && !meta.useWorktree);
          if (conflicting) {
            sendJson(req, res, 409, {
              ok: false,
              error: `W katalogu "${targetRepo}" trwa już aktywne zadanie (${conflicting[0]}). Poczekaj lub włącz worktree.`,
            });
            return;
          }
        }

        const controller = new AbortController();
        const runControl = { controller, pauseRequested: false, repoRoot: targetRepo, useWorktree: effectiveUseWorktree };
        let assignedId = null;
        let resolvedResult = null;
        let settled = false;

        const effectiveApprovals = body.fullAutonomy === true && initiatedBy === "user"
          ? { destructive: true, massChanges: true, externalCommands: true, ...(body.approvals || {}) }
          : (body.approvals || {});
        const promise = executeAutopilotMission({
          goal,
          repoRoot: targetRepo,
          providerPool: pool,
          costPolicy: policyCheck.costPolicy,
          promoBudget: policyCheck.promoBudget,
          overrideKeys: body.providerKeys || {},
          allowCompetitive: body.allowCompetitive === true,
          approvals: effectiveApprovals,
          initiatedBy,
          userApprovedPaid: body.userApprovedPaid === true,
          maxDurationMs: body.maxDurationMs ? Number(body.maxDurationMs) : null,
          maxIterations: body.maxIterations ? Number(body.maxIterations) : null,
          maxRepairCycles: body.maxRepairCycles ? Number(body.maxRepairCycles) : null,
          useWorktree: typeof body.useWorktree === "boolean" ? body.useWorktree : null,
          verifyCommands: Array.isArray(body.verifyCommands) ? body.verifyCommands : null,
          probeLocal: body.probe !== false,
          signal: controller.signal,
          shouldPause: () => runControl.pauseRequested,
          onEvent: (ev, st) => {
            if (!assignedId && st?.id) {
              assignedId = st.id;
              runControl.useWorktree = Boolean(st.worktreePath);
              if (st.status !== "waiting_approval" && st.status !== "blocked") {
                activeRuns.set(st.id, runControl);
              }
            }
            if (st?.id) broadcastSse(st.id, ev, st);
          },
        }).then((r) => {
          resolvedResult = r;
          return r;
        }).finally(() => {
          settled = true;
          if (assignedId) activeRuns.delete(assignedId);
        });

        if (body.wait === true) {
          const result = await promise;
          sendJson(req, res, 200, {
            ok: result.ok,
            verdict: result.verdict,
            status: result.status,
            decisionRequired: result.decisionRequired,
            missionPlan: result.missionPlan,
            run: result.run,
            competitive: result.competitive,
          });
          return;
        }

        const deadline = Date.now() + 2000;
        while (!assignedId && !settled && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 25));
        }
        if (settled && resolvedResult) {
          sendJson(req, res, 200, {
            ok: resolvedResult.ok,
            runId: resolvedResult.run?.id || assignedId,
            verdict: resolvedResult.verdict,
            status: resolvedResult.status,
            decisionRequired: resolvedResult.decisionRequired,
            missionPlan: resolvedResult.missionPlan,
            run: resolvedResult.run,
            competitive: resolvedResult.competitive,
          });
          return;
        }
        const store = createForgeStore(targetRepo);
        const snapshot = assignedId ? store.loadRun(assignedId) : null;
        sendJson(req, res, 202, {
          ok: true,
          runId: assignedId,
          status: snapshot?.status || "scouting",
          decisionRequired: Boolean(snapshot?.pendingDecision?.required),
          run: snapshot,
        });
        return;
      }

      const decideMatch = pathname.match(/^\/api\/autopilot\/([A-Za-z0-9._-]+)\/decide$/);
      if (decideMatch && req.method === "POST") {
        const [, runId] = decideMatch;
        const body = await readJsonBody(req);
        const targetRepo = resolveRepoRoot(body.repoPath || urlObj.searchParams.get("path"));
        const decision = String(body.decision || "").trim().toLowerCase();
        const initiatedBy = body.initiatedBy === "agent" ? "agent" : "user";
        if (initiatedBy === "agent") {
          sendJson(req, res, 403, { ok: false, code: "SELF_APPROVAL_DENIED", error: "Agent nie może samodzielnie zatwierdzić operacji wymagającej decyzji użytkownika." });
          return;
        }
        const controller = new AbortController();
        const runControl = { controller, pauseRequested: false, repoRoot: targetRepo, useWorktree: false };
        if (decision === "approve") activeRuns.set(runId, runControl);

        const promise = decideAutopilotMission({
          runId,
          repoRoot: targetRepo,
          decision,
          providerPool: pool,
          overrideKeys: body.providerKeys || {},
          initiatedBy,
          userApprovedPaid: body.userApprovedPaid === true,
          signal: controller.signal,
          shouldPause: () => runControl.pauseRequested,
          onEvent: (ev, st) => broadcastSse(st.id, ev, st),
        }).finally(() => activeRuns.delete(runId));

        if (body.wait === true || decision === "reject") {
          const result = await promise;
          sendJson(req, res, 200, { ok: result.ok, verdict: result.verdict, status: result.status, run: result.run });
          return;
        }
        const refreshed = createForgeStore(targetRepo).loadRun(runId);
        sendJson(req, res, 202, { ok: true, runId, decision: "approve", resumed: true, status: refreshed?.status || "queued", run: refreshed });
        return;
      }

      if (req.method === "POST" && pathname === "/api/runs") {
        const body = await readJsonBody(req);
        const goal = String(body.goal || "").trim();
        if (!goal) {
          sendJson(req, res, 400, { ok: false, error: "Podaj cel zadania (pole 'goal')." });
          return;
        }
        const targetRepo = resolveRepoRoot(body.repoPath);
        const useWorktree = body.useWorktree === true;
        // Ochrona współbieżności: 2 zadania bez izolacji worktree NIE mogą modyfikować tego samego katalogu roboczego!
        if (!useWorktree) {
          const conflicting = [...activeRuns.entries()].find(([, meta]) => meta.repoRoot === targetRepo && !meta.useWorktree);
          if (conflicting) {
            sendJson(req, res, 409, {
              ok: false,
              error: `W katalogu "${targetRepo}" trwa już aktywne zadanie (${conflicting[0]}). Użyj useWorktree: true dla równoległej izolacji lub poczekaj na zakończenie.`,
            });
            return;
          }
        }
        const policyCheck = enforceBudgetPolicyGuard({
          requestedPolicy: String(body.costPolicy || "zero_cost"),
          requestedPromoBudget: body.promoBudget || null,
          initiatedBy: body.initiatedBy === "agent" ? "agent" : "user",
          userApprovedPaid: body.userApprovedPaid === true,
        });
        const costPolicy = policyCheck.costPolicy;
        const controller = new AbortController();
        const runControl = { controller, pauseRequested: false, repoRoot: targetRepo, useWorktree };
        let assignedId = null;

        // Uruchom asynchronicznie (lub synchronicznie gdy `wait: true` — wygodne w testach/CLI)
        const promise = executeForgeRun({
          goal,
          repoRoot: targetRepo,
          providerPool: pool,
          costPolicy,
          promoBudget: policyCheck.promoBudget,
          useWorktree,
          adaptive: body.adaptive !== false,
          leanSimple: body.leanSimple === true,
          overrideKeys: body.providerKeys || {},
          maxIterations: Math.min(30, Math.max(2, Number(body.maxIterations) || 12)),
          maxRepairCycles: Math.min(6, Math.max(1, Number(body.maxRepairCycles) || 3)),
          maxDurationMs: Number(body.maxDurationMs) || 0,
          verifyCommands: Array.isArray(body.verifyCommands) ? body.verifyCommands : null,
          signal: controller.signal,
          shouldPause: () => runControl.pauseRequested,
          onEvent: (ev, st) => {
            if (!assignedId) {
              assignedId = st.id;
              activeRuns.set(st.id, runControl);
            }
            broadcastSse(st.id, ev, st);
          },
        }).finally(() => {
          if (assignedId) activeRuns.delete(assignedId);
        });

        if (body.wait === true) {
          const finalState = await promise;
          sendJson(req, res, 200, { ok: true, run: finalState });
          return;
        }

        const deadline = Date.now() + 2000;
        while (!assignedId && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 25));
        }
        const store = createForgeStore(targetRepo);
        const snapshot = assignedId ? store.loadRun(assignedId) : null;
        sendJson(req, res, 202, { ok: true, runId: assignedId, run: snapshot });
        return;
      }

      if (req.method === "POST" && pathname === "/api/runs/competitive") {
        const body = await readJsonBody(req);
        const goal = String(body.goal || "").trim();
        if (!goal) {
          sendJson(req, res, 400, { ok: false, error: "Podaj cel zadania (pole 'goal')." });
          return;
        }
        const initiatedBy = body.initiatedBy === "agent" ? "agent" : "user";
        const userApprovedPaid = body.userApprovedPaid === true;
        const policyCheck = enforceBudgetPolicyGuard({
          requestedPolicy: String(body.costPolicy || "zero_cost"),
          requestedPromoBudget: body.promoBudget || null,
          initiatedBy,
          userApprovedPaid,
        });
        const rawCandidates = Array.isArray(body.candidates) ? body.candidates : [];
        const safeCandidates = rawCandidates.map((cand) => {
          if (!cand || typeof cand !== "object") return cand;
          const candCheck = enforceBudgetPolicyGuard({
            requestedPolicy: String(cand.costPolicy || policyCheck.costPolicy),
            requestedPromoBudget: cand.promoBudget ?? policyCheck.promoBudget,
            initiatedBy,
            userApprovedPaid,
          });
          return {
            ...cand,
            costPolicy: candCheck.costPolicy,
            promoBudget: candCheck.promoBudget,
          };
        });
        const targetRepo = resolveRepoRoot(body.repoPath);
        const result = await executeCompetitiveForgeRun({
          goal,
          repoRoot: targetRepo,
          providerPool: pool,
          candidates: safeCandidates,
          costPolicy: policyCheck.costPolicy,
          promoBudget: policyCheck.promoBudget,
          overrideKeys: body.providerKeys || {},
          maxIterations: Math.min(24, Math.max(2, Number(body.maxIterations) || 12)),
          maxRepairCycles: Math.min(4, Math.max(1, Number(body.maxRepairCycles) || 2)),
          maxDurationMs: Number(body.maxDurationMs) || 0,
          verifyCommands: Array.isArray(body.verifyCommands) ? body.verifyCommands : null,
          applyWinner: body.applyWinner !== false,
        });
        sendJson(req, res, 200, { ok: result.ok, competitive: result });
        return;
      }

      const runMatch = pathname.match(/^\/api\/runs\/([A-Za-z0-9._-]+)(?:\/(events|pause|resume|cancel|rollback))?$/);
      if (runMatch) {
        const [, runId, action] = runMatch;
        const targetRepo = resolveRepoRoot(urlObj.searchParams.get("path"));
        const store = createForgeStore(targetRepo);

        if (!action && req.method === "GET") {
          const run = store.loadRun(runId);
          if (!run) { sendJson(req, res, 404, { ok: false, error: "Nie znaleziono zadania." }); return; }
          sendJson(req, res, 200, { ok: true, run, events: store.readEvents(runId, 150) });
          return;
        }

        if (action === "events" && req.method === "GET") {
          if (sseClients.size >= MAX_SSE_CLIENTS) {
            res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "5", ...corsHeaders(req) });
            res.end(JSON.stringify({ ok: false, error: "Przekroczono limit równoległych strumieni SSE." }));
            return;
          }
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
            ...corsHeaders(req),
          });
          res.write(`event: connected\ndata: ${JSON.stringify({ runId, at: new Date().toISOString() })}\n\n`);
          const keepAlive = setInterval(() => {
            if (res.writableEnded || res.destroyed) { clearInterval(keepAlive); sseClients.delete(client); return; }
            try { res.write(": keep-alive\n\n"); } catch { clearInterval(keepAlive); sseClients.delete(client); }
          }, 20_000);
          const client = { res, runId, keepAlive };
          sseClients.add(client);
          const cleanup = () => { clearInterval(keepAlive); sseClients.delete(client); };
          req.on("close", cleanup);
          res.on("close", cleanup);
          res.on("error", cleanup);
          return;
        }

        if (action === "pause" && req.method === "POST") {
          const active = activeRuns.get(runId);
          if (active) active.pauseRequested = true;
          sendJson(req, res, 200, { ok: true, runId, pauseRequested: Boolean(active) });
          return;
        }

        if (action === "cancel" && req.method === "POST") {
          const active = activeRuns.get(runId);
          if (active) active.controller.abort();
          sendJson(req, res, 200, { ok: true, runId, aborted: Boolean(active) });
          return;
        }

        if (action === "rollback" && req.method === "POST") {
          if (activeRuns.has(runId)) {
            sendJson(req, res, 409, { ok: false, error: `Zadanie "${runId}" jest nadal aktywne — najpierw je anuluj przed wycofaniem zmian.` });
            return;
          }
          const body = await readJsonBody(req);
          const repoForRollback = resolveRepoRoot(body.repoPath || urlObj.searchParams.get("path"));
          const resRollback = rollbackForgeRun({ repoRoot: repoForRollback, runId });
          sendJson(req, res, 200, { ok: true, runId, rollback: resRollback });
          return;
        }

        if (action === "resume" && req.method === "POST") {
          const body = await readJsonBody(req);
          const repoForResume = resolveRepoRoot(body.repoPath || urlObj.searchParams.get("path"));
          const savedBefore = createForgeStore(repoForResume).loadRun(runId);
          if (!savedBefore) {
            sendJson(req, res, 404, { ok: false, error: `Nie znaleziono zadania "${runId}".` });
            return;
          }
          if (savedBefore.status === "waiting_approval") {
            sendJson(req, res, 409, {
              ok: false,
              code: "APPROVAL_REQUIRED",
              error: `Zadanie "${runId}" oczekuje na jawną decyzję użytkownika (użyj POST /api/autopilot/${runId}/decide).`,
            });
            return;
          }
          if (activeRuns.has(runId)) {
            sendJson(req, res, 409, { ok: false, error: `Zadanie "${runId}" jest już uruchomione.` });
            return;
          }
          const conflicting = [...activeRuns.entries()].find(([, meta]) => meta.repoRoot === repoForResume && !meta.useWorktree);
          if (conflicting) {
            sendJson(req, res, 409, {
              ok: false,
              error: `W katalogu "${repoForResume}" trwa już aktywne zadanie (${conflicting[0]}).`,
            });
            return;
          }
          const controller = new AbortController();
          const runControl = { controller, pauseRequested: false, repoRoot: repoForResume, useWorktree: false };
          activeRuns.set(runId, runControl);
          const promise = resumeAutopilotMission({
            runId,
            repoRoot: repoForResume,
            providerPool: pool,
            overrideKeys: body.providerKeys || {},
            maxDurationMs: body.maxDurationMs ? Number(body.maxDurationMs) : null,
            maxIterations: body.maxIterations ? Number(body.maxIterations) : null,
            signal: controller.signal,
            shouldPause: () => runControl.pauseRequested,
            onEvent: (ev, st) => broadcastSse(st.id, ev, st),
          }).finally(() => activeRuns.delete(runId));

          if (body.wait === true) {
            const finalRes = await promise;
            sendJson(req, res, 200, { ok: true, run: finalRes.run, verdict: finalRes.verdict });
            return;
          }
          const refreshed = createForgeStore(repoForResume).loadRun(runId);
          sendJson(req, res, 202, { ok: true, runId, resumed: true, status: refreshed?.status || "queued", run: refreshed });
          return;
        }
      }

      sendJson(req, res, 404, { ok: false, error: `Nieznana trasa Forge: ${req.method} ${pathname}` });
    } catch (e) {
      if (res.headersSent || res.writableEnded) return;
      const code = e?.code || null;
      const status =
        code === "BUDGET_ESCALATION_DENIED" ||
        code === "PAID_APPROVAL_REQUIRED" ||
        code === "SELF_APPROVAL_DENIED" ||
        code === "BUDGET_POLICY_ESCALATION_BLOCKED" ||
        code === "REPO_ESCAPE_BLOCKED"
          ? 403
          : code === "APPROVAL_REQUIRED"
            ? 409
            : 400;
      sendJson(req, res, status, { ok: false, ...(code ? { code } : {}), error: e instanceof Error ? e.message : String(e) });
    }
  });

  server.on("clientError", (_err, socket) => {
    if (socket && socket.writable && !socket.destroyed) {
      try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch { /* ignore */ }
    }
    try { socket?.destroy(); } catch { /* ignore */ }
  });

  async function start() {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => resolve());
    });
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    writeRuntimeConnectionFile(actualPort);
    return { port: actualPort, host, token, url: `http://${host}:${actualPort}` };
  }

  async function close() {
    for (const active of activeRuns.values()) active.controller.abort();
    nonstopQueue.shutdown?.();
    daemon.shutdown?.();
    pool.close?.();
    for (const c of [...sseClients]) {
      clearInterval(c.keepAlive);
      try { c.res.end(); } catch { /* ignore */ }
    }
    sseClients.clear();
    await new Promise((resolve) => server.close(() => resolve()));
    if (runtimeDir) {
      try {
        const connPath = path.join(runtimeDir, "connection.json");
        if (fs.existsSync(connPath)) {
          const cur = JSON.parse(fs.readFileSync(connPath, "utf8"));
          if (!cur?.pid || cur.pid === process.pid) {
            fs.unlinkSync(connPath);
          }
        }
      } catch { /* ignore */ }
    }
  }

  return { server, start, close, token, pool, infinityRouter };
}

// Bezpośrednie uruchomienie: `node forge/server.mjs`
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const isSocketNoise = (err) => {
    const code = String(err?.code || "");
    return code === "EPIPE" || code === "ECONNRESET" || code === "ERR_STREAM_WRITE_AFTER_END";
  };
  process.on("unhandledRejection", (reason) => {
    if (isSocketNoise(reason)) return;
    console.error("⚠ [Forge] nieobsłużone odrzucenie:", reason instanceof Error ? reason.message : String(reason));
  });
  process.on("uncaughtException", (err) => {
    if (isSocketNoise(err)) return;
    console.error("⚠ [Forge] nieobsłużony wyjątek:", err instanceof Error ? err.message : String(err));
  });
  const srv = createForgeServer();
  srv.start().then(({ url }) => {
    console.log(`⚒ JARVIS Forge Server v${VERSION} działa na ${url} (loopback-only, 0-USD default)`);
  }).catch((err) => {
    console.error(`❌ Nie udało się uruchomić JARVIS Forge Server: ${err.message}`);
    process.exit(1);
  });
  const shutdown = () => srv.close().finally(() => process.exit(0));
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
