#!/usr/bin/env node
/**
 * JARVIS Portable Omni-Owner Edition — Główny serwis backendu SQLite/World Brain (Etap P3).
 *
 * Uruchamiany jako osobny proces Node >= 22 (dzięki `node:sqlite`), komunikujący się przez
 * JSON-Lines na stdin/stdout z głównym procesem Electron (`electron/omni-bridge.cjs`).
 * Zachowuje pełną spójność na pendrive USB: Lease, UnplugGuard, kolejka SQLite, migracje.
 */

import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";
import { detectPortableRoot, ensureLayout, initPortableRoot, hasMarker, runCapabilityProbe } from "./core/paths.mjs";
import { acquireLease, heartbeatLease, inspectLease, releaseLease, recoverLease } from "./core/lease.mjs";
import { closeAllDbs, openSerializedDb, toAsyncDb } from "./core/sqliteQueue.mjs";
import { applyMigrations } from "./core/migrations.mjs";
import { createUnplugGuard } from "./core/unplugGuard.mjs";
import { exportCapsule, restoreCapsule, verifyCapsuleRestore } from "./core/jvault.mjs";
import { createWorldGraph } from "./brain/worldGraph.mjs";
import { createExperienceMemory } from "./brain/experienceMemory.mjs";
import { createKnowledgeVault } from "./brain/knowledgeVault.mjs";
import { assembleDeepContext, assembleHotContext, parseMemoryCommand } from "./brain/contextAssembler.mjs";
import { runIdleInsights, scanOpportunities } from "./brain/insightWorker.mjs";
import { createCapabilityGapEngine } from "./brain/capabilityGapEngine.mjs";
import {
  buildOAuthAuthorizationUrl,
  createPkcePair,
  probeHostIntegrations,
  selectLinuxAutomationCascade,
  validatePolkitAction,
} from "./operator/universalOperator.mjs";
import { loadProtectedKernelPaths, assertSelfDevPathsAllowed } from "./selfdev/protectedPaths.mjs";
import { createMissionControl } from "./selfdev/missionControl.mjs";
import { createMissionWorktree, repairMovedWorktrees, listManagedWorktrees } from "./selfdev/worktreeManager.mjs";
import { runFastStartAssimilation, runBackgroundDiscovery, listKnownHosts } from "./host/hostAssimilation.mjs";
import { createQrShowcaseBridge } from "./showcase/qrBridge.mjs";
import { stageCloudBackupBundle, verifyStagedChecksums } from "./cloud/gdriveBackup.mjs";
import { createQuotaLedger } from "./brain/quotaLedger.mjs";
import { createFlightRecorder } from "./forge/flightRecorder.mjs";
import { createBacklogStore } from "./forge/backlogStore.mjs";
import { createLivePatchManager } from "./forge/livePatch.mjs";

const START_TIME = Date.now();

/**
 * Tworzy kontroler serwisu Omni na przekazanym lub automatycznie wykrytym korzeniu przenośnym.
 * Może być użyty zarówno przez pętlę stdio procesu, jak i w testach integracyjnych.
 */
export async function createOmniService({
  root: explicitRoot,
  appVersion = "3.0.0",
  enableUnplugGuard = true,
  heartbeatMs = 5000,
  onEvent,
} = {}) {
  const detected = explicitRoot ? { root: path.resolve(explicitRoot), source: "explicit" } : detectPortableRoot();
  const root = detected.root;
  if (!hasMarker(root)) {
    initPortableRoot(root);
  } else {
    ensureLayout(root);
  }

  const capabilities = runCapabilityProbe(root);
  const leaseResult = acquireLease(root, { ttlMs: 30000, mode: "owner" });
  if (!leaseResult.ok) {
    const err = new Error(`Nie można przejąć dzierżawy profilu przenośnego: ${leaseResult.code || "LEASE_BUSY"}`);
    err.code = leaseResult.code || "LEASE_BUSY";
    err.details = leaseResult;
    throw err;
  }

  const dbPath = path.join(root, "profile", "world-brain.sqlite");
  const rawDb = openSerializedDb(dbPath, { fsType: capabilities.fsType });
  const db = toAsyncDb(rawDb);
  const graph = createWorldGraph(db);
  const scars = createExperienceMemory(db);
  const kv = createKnowledgeVault(db);
  const quotaLedger = createQuotaLedger(db);
  const flightRecorder = createFlightRecorder(root);
  const backlogStore = createBacklogStore({ db, graph, scars, exportDir: paramsRepoOrCwd() });
  const livePatch = createLivePatchManager({ repoDir: paramsRepoOrCwd(), root, flightRecorder });
  const gapEngine = createCapabilityGapEngine({ db, graph, scars, backlogStore });
  const missionControl = createMissionControl({ root });
  let qrBridge = null;

  function paramsRepoOrCwd() {
    return process.env.JARVIS_REPO_DIR ? path.resolve(process.env.JARVIS_REPO_DIR) : process.cwd();
  }

  await graph.init();
  await scars.init();
  await kv.init();
  await quotaLedger.init();
  await backlogStore.init();
  await gapEngine.init();
  await applyMigrations(db, [], {
    appVersion,
    backupDir: path.join(root, "profile", "snapshots"),
  });

  let unpluggedState = false;
  let closed = false;

  const unplugGuard = enableUnplugGuard
    ? createUnplugGuard({
        root,
        intervalMs: 2500,
        onUnplug: (info) => {
          unpluggedState = true;
          onEvent?.({ event: "unplug", ...info });
        },
        onReturn: (info) => {
          unpluggedState = false;
          onEvent?.({ event: "return", ...info });
        },
      })
    : null;
  if (unplugGuard) unplugGuard.start();

  const hbTimer =
    heartbeatMs > 0
      ? setInterval(() => {
          try {
            if (!closed && !unpluggedState) heartbeatLease(root, { sessionId: leaseResult.lease.session_id });
          } catch {
            // UnplugGuard zaraportuje brak nośnika.
          }
        }, heartbeatMs)
      : null;
  if (hbTimer) hbTimer.unref();

  const emitStatus = () => ({
    ready: !closed && !unpluggedState,
    unplugged: unpluggedState,
    root,
    rootSource: detected.source,
    appVersion,
    fsType: capabilities.fsType,
    capabilities,
    lease: inspectLease(root),
    uptimeSec: Math.round((Date.now() - START_TIME) / 1000),
    pid: process.pid,
  });

  async function shutdown() {
    if (closed) return { ok: true, alreadyClosed: true };
    closed = true;
    if (qrBridge) {
      try {
        await qrBridge.stop();
      } catch {
        /* ignoruj */
      }
      qrBridge = null;
    }
    if (hbTimer) clearInterval(hbTimer);
    if (unplugGuard) unplugGuard.stop();
    await closeAllDbs();
    try {
      releaseLease(root);
    } catch {
      /* wyjście nawet przy utracie nośnika */
    }
    return { ok: true };
  }

  async function handle(method, params = {}) {
    if (closed && method !== "status.ping") {
      const err = new Error("Serwis Omni został zamknięty.");
      err.code = "SERVICE_CLOSED";
      throw err;
    }
    switch (method) {
      case "status.ping":
        return { pong: true, pid: process.pid, unplugged: unpluggedState, ts: new Date().toISOString() };
      case "status.get":
        return emitStatus();
      case "status.shutdown":
        return shutdown();

      case "lease.inspect":
        return inspectLease(root);
      case "lease.recover":
        return recoverLease(root, params);

      // World Graph
      case "graph.upsertEntity":
        return graph.upsertEntity(params);
      case "graph.getEntity":
        return graph.getEntity(params.id);
      case "graph.relate":
        return graph.relate(params);
      case "graph.assert":
        return graph.assert(params);
      case "graph.currentFacts":
        return graph.currentFacts(params.subject);
      case "graph.factsAt":
        return graph.factsAt(params.subject, params.ts, { recordedBefore: params.recordedBefore });
      case "graph.neighbors":
        return graph.neighbors(params.id, { depth: params.depth, relType: params.relType });
      case "graph.retractFact":
        return graph.retractFact(params.id, { reason: params.reason });
      case "graph.explainFact":
        return graph.explainFact(params.id);
      case "graph.listContested":
        return graph.listContested({ limit: params.limit });

      // Experience Memory (Blizny)
      case "scars.record":
        return scars.recordScar(params);
      case "scars.find":
        return scars.findScars(params.symptom, {
          limit: params.limit,
          minScore: params.minScore,
          environment: params.environment,
        });
      case "scars.markApplied":
        return scars.markApplied(params.id, { success: params.success });
      case "scars.list":
        return scars.listScars({ includeQuarantined: params.includeQuarantined, limit: params.limit });
      case "scars.release":
        return scars.releaseFromQuarantine(params.id, { ownerConfirmed: params.ownerConfirmed });

      // Knowledge Vault (FTS5 + wektory + RRF)
      case "kv.indexText":
        return kv.indexText(params);
      case "kv.indexDirectory":
        return kv.indexDirectory(params.dir, {
          root: params.root || root,
          prune: params.prune,
          maxFileBytes: params.maxFileBytes,
        });
      case "kv.search": {
        const hits = await kv.search(params.query, {
          limit: params.limit,
          graphUris: params.graphUris,
          candidates: params.candidates,
        });
        return {
          items: [...hits],
          tookMs: hits.tookMs,
          ftsQuery: hits.ftsQuery,
        };
      }
      case "kv.stats":
        return kv.stats();
      case "kv.removeUri":
        return kv.removeUri(params.uri);

      // Context Assembler & Naturalne polecenia pamięci
      case "context.hot":
        return assembleHotContext({ graph, scars, kv, ...params });
      case "context.deep":
        return assembleDeepContext({ graph, scars, kv, ...params });
      case "memory.parseCommand":
        return parseMemoryCommand(params.input);

      // Idle Insights
      case "insight.run":
        return runIdleInsights({ graph, scars, kv, maxInsights: params.maxInsights });

      // Kapsuły .jvault
      case "jvault.export":
        return exportCapsule({
          root,
          dbFiles: params.dbFiles || [dbPath],
          extraFiles: params.extraFiles || [],
          password: params.password,
          outPath: params.outPath,
          kdf: params.kdf,
        });
      case "jvault.restore":
        return restoreCapsule(params);
      case "jvault.verify":
        return verifyCapsuleRestore(params);

      // Universal Integration Operator (P5)
      case "operator.probe":
        return probeHostIntegrations();
      case "operator.pkceCreate": {
        const pair = createPkcePair();
        const url = params.authEndpoint
          ? buildOAuthAuthorizationUrl({ ...params, codeChallenge: pair.codeChallenge })
          : null;
        return { ...pair, authUrl: url };
      }
      case "operator.polkitCheck":
        return validatePolkitAction(params.actionId, params.extraArgs);
      case "operator.linuxCascade":
        return selectLinuxAutomationCascade(params);

      // Self-Dev Engine & Releases (P6)
      case "selfdev.protectedPaths":
        return { paths: loadProtectedKernelPaths() };
      case "selfdev.checkPaths":
        return assertSelfDevPathsAllowed(params.paths || [], {
          ring: params.ring || "R2_AUTONOMOUS_SAFE",
          ownerApproved: params.ownerApproved === true,
        });
      case "selfdev.breakerStatus":
        return missionControl.breakerStatus();
      case "selfdev.resetBreaker":
        return missionControl.resetBreaker({ ownerConfirmed: params.ownerConfirmed === true });
      case "selfdev.worktreeCreate":
        return createMissionWorktree({
          repoDir: params.repoDir,
          worktreesDir: path.join(root, "cache", "worktrees"),
          missionId: params.missionId,
          baseRef: params.baseRef || "HEAD",
        });
      case "selfdev.worktreeRepair":
        return repairMovedWorktrees(params.repoDir, path.join(root, "cache", "worktrees"));
      case "selfdev.worktreeList":
        return listManagedWorktrees(params.repoDir);
      case "mission.create":
        return missionControl.createMission(params);
      case "mission.advance":
        return missionControl.advanceMission(params.missionId, params);
      case "mission.complete":
        return missionControl.completeMission(params.missionId, params);
      case "mission.abort":
        return missionControl.abortMission(params.missionId, params.reason);
      case "mission.list":
        return missionControl.listMissions();
      case "release.status":
        return missionControl.releases ? missionControl.releases.getState() : { current: null, previous: null };
      case "release.record":
        return missionControl.releases ? missionControl.releases.recordRelease(params) : null;
      case "release.markHealthy":
        return missionControl.releases ? missionControl.releases.markBootHealthy() : null;
      case "release.rollback":
        return missionControl.releases ? missionControl.releases.rollbackToPrevious(params) : { ok: false };

      // Staged Host Assimilation (P7)
      case "host.fastStart":
        return runFastStartAssimilation({ root, hostId: params.hostId || process.env.JARVIS_HOST_ID, hostnameOverride: params.hostnameOverride });
      case "host.discover":
        return runBackgroundDiscovery({ root, hostId: params.hostId || process.env.JARVIS_HOST_ID, checkOllama: params.checkOllama !== false });
      case "host.listKnown":
        return listKnownHosts(root);

      // Live Showcase & QR Guest Bridge (P8)
      case "showcase.createSession": {
        if (!qrBridge) qrBridge = createQrShowcaseBridge();
        const started = await qrBridge.start();
        const session = qrBridge.createSession({ label: params.label || "Live Showcase JARVIS" });
        session.url = `http://${started.host}:${started.port}/?token=${session.guestToken}`;
        return { host: started.host, port: started.port, session };
      }
      case "showcase.status":
        return qrBridge ? qrBridge.getStatus() : { running: false, session: null, usedNoncesCount: 0, auditCount: 0 };
      case "showcase.audit":
        return qrBridge ? qrBridge.getAudit() : [];
      case "showcase.stop":
        if (!qrBridge) return { ok: true, alreadyStopped: true };
        return qrBridge.stop();

      // Google Drive Backup Staging (P9)
      case "cloud.stageBackup":
        return stageCloudBackupBundle({
          repoDir: params.repoDir || process.cwd(),
          portableRoot: root,
          outDir: params.outDir || path.join(root, "backups", `v3.0-${Date.now()}`),
          capsulePassword: params.capsulePassword,
          label: params.label || "v3.0",
        });
      case "cloud.verifyStage":
        return verifyStagedChecksums(params.outDir);

      // Zero-Cost Quota Ledger & probeFreeProviders (Faza 1)
      case "quota.snapshot":
        return quotaLedger.getSnapshot();
      case "quota.record":
        return quotaLedger.recordCallOutcome(params);
      case "quota.probeFreeProviders":
        return quotaLedger.probeFreeProviders(params);
      case "quota.harvesterCheck":
        return quotaLedger.canHarvesterConsume(params.providerId, params.modelId, params);

      // Jarvis Forge Flight Recorder, Backlog & Safe Live-Patch (Faza 2)
      case "forge.captureFix":
        return backlogStore.addFixItem(params);
      case "forge.listBacklog":
        return backlogStore.listItems(params);
      case "forge.updateBacklogStatus":
        return backlogStore.updateStatus(params.id, params.status, params);
      case "forge.recordRouting":
        return flightRecorder.recordRouting(params);
      case "forge.recordExecution":
        return flightRecorder.recordExecution(params);
      case "forge.listTraces":
        return flightRecorder.listRecentTraces(params.limit);
      case "forge.queryTrace":
        return flightRecorder.queryByTraceId(params.traceId);
      case "forge.testLivePatch":
        return livePatch.testPatchInWorktree(params);
      case "forge.applyLivePatch":
        return livePatch.applyVerifiedWorktree(params.worktreePath, params.files);
      case "forge.status":
        return {
          worktreesBase: livePatch.worktreesBase,
          tracesCount: flightRecorder.listRecentTraces(50).length,
          backlogCount: (await backlogStore.listItems({ limit: 500 })).length,
        };

      // Capability Gap & Shadow Mode + Opportunity Engine (Faza 3)
      case "gaps.record":
        return gapEngine.detectAndRecord(params);
      case "gaps.recordDialogue":
        return gapEngine.recordEphemeralDialogue(params);
      case "gaps.prune":
        return gapEngine.pruneExpiredLogs(params);
      case "gaps.listGaps":
        return gapEngine.listGaps(params);
      case "gaps.genome":
        return gapEngine.listGenome(params);
      case "gaps.crystallize":
        return gapEngine.crystallizeGapToShadow(params);
      case "gaps.listShadow":
        return gapEngine.listShadowCapabilities(params);
      case "gaps.feedback":
        return gapEngine.recordOwnerFeedback(params.id, params);
      case "opportunity.scan":
        return scanOpportunities({
          repoDir: params.repoDir || paramsRepoOrCwd(),
          graph,
          scars,
          flightRecorder,
          gapEngine,
          livePatch,
          candidates: params.candidates || null,
          verifyInWorktree: params.verifyInWorktree === true,
          maxOpportunities: params.maxOpportunities,
        });

      // AETHER Omniverse — trwała personalizacja, Gesture DNA i sceny w istniejącym WorldGraph (Etap A5)
      case "aether.savePreference": {
        if (params.ownerConsent !== true) {
          const err = new Error("Zapis preferencji AETHER wymaga świadomej zgody właściciela (ownerConsent: true).");
          err.code = "CONSENT_REQUIRED";
          throw err;
        }
        await graph.upsertEntity({
          id: "aether:preferences",
          kind: "aether_preference",
          name: "JARVIS AETHER Preferences",
          attrs: { updatedAt: new Date().toISOString() },
        });
        return graph.assert({
          subject: "aether:preferences",
          predicate: "active_profile",
          value: {
            artDirection: params.artDirection || "ASTRAL_BRONZE_OBSIDIAN",
            presenceForm: params.presenceForm || "SYNTH",
            preferredWorld: params.preferredWorld || "THE_PRESENCE_CHAMBER",
          },
          tier: 1,
          sourceRef: "aether-owner-consent",
        });
      }
      case "aether.loadPreferences":
        return graph.currentFacts("aether:preferences");
      case "aether.saveGesture": {
        if (params.ownerConsent !== true) {
          const err = new Error("Zapis gestu w Gesture DNA wymaga świadomej zgody właściciela (ownerConsent: true).");
          err.code = "CONSENT_REQUIRED";
          throw err;
        }
        const g = params.gesture || {};
        const gestureId = String(g.id || `gesture_${Date.now()}`);
        await graph.upsertEntity({
          id: "aether:gestures",
          kind: "aether_gesture_catalog",
          name: "AETHER Gesture DNA Catalog",
        });
        return graph.assert({
          subject: "aether:gestures",
          predicate: gestureId,
          value: g,
          tier: 1,
          sourceRef: "aether-gesture-consent",
        });
      }
      case "aether.listGestures":
        return graph.currentFacts("aether:gestures");
      case "aether.saveScene": {
        if (params.ownerConsent !== true) {
          const err = new Error("Zapis sceny AETHER wymaga świadomej zgody właściciela (ownerConsent: true).");
          err.code = "CONSENT_REQUIRED";
          throw err;
        }
        const s = params.scene || {};
        const sceneId = String(s.id || `scene_${Date.now()}`);
        await graph.upsertEntity({
          id: "aether:scenes",
          kind: "aether_scene_catalog",
          name: "AETHER Scene Blueprints",
        });
        return graph.assert({
          subject: "aether:scenes",
          predicate: sceneId,
          value: s,
          tier: 1,
          sourceRef: "aether-scene-consent",
        });
      }
      case "aether.listScenes":
        return graph.currentFacts("aether:scenes");

      default: {
        const err = new Error(`Nieznana metoda Omni Service: ${method}`);
        err.code = "METHOD_NOT_FOUND";
        throw err;
      }
    }
  }

  return {
    root,
    dbPath,
    graph,
    scars,
    kv,
    handle,
    shutdown,
    status: emitStatus,
  };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root" && argv[i + 1]) out.root = argv[++i];
    else if (a === "--host-id" && argv[i + 1]) out.hostId = argv[++i];
    else if (a === "--no-unplug-guard") out.enableUnplugGuard = false;
  }
  return out;
}

async function runStdioServer() {
  const args = parseCliArgs(process.argv.slice(2));
  const writeLine = (obj) => {
    try {
      process.stdout.write(`${JSON.stringify(obj)}\n`);
    } catch {
      // Zamknięty stdout podczas wyłączania procesu.
    }
  };

  let service;
  try {
    service = await createOmniService({
      root: args.root,
      enableUnplugGuard: args.enableUnplugGuard !== false,
      onEvent: (ev) => writeLine({ type: "event", ...ev }),
    });
  } catch (err) {
    writeLine({
      type: "boot-error",
      error: err?.message || String(err),
      code: err?.code || "BOOT_FAILED",
    });
    process.exitCode = 1;
    return;
  }

  writeLine({ type: "ready", root: service.root, fsType: service.status().fsType, pid: process.pid });

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const clean = String(line || "").trim();
    if (!clean) return;
    let req;
    try {
      req = JSON.parse(clean);
    } catch {
      writeLine({ id: null, ok: false, error: "Niepoprawny JSON żądania", code: "BAD_JSON" });
      return;
    }
    const id = req.id ?? null;
    try {
      const result = await service.handle(String(req.method || ""), req.params || {});
      writeLine({ id, ok: true, result });
      if (req.method === "status.shutdown") {
        rl.close();
      }
    } catch (err) {
      writeLine({ id, ok: false, error: err?.message || String(err), code: err?.code || "RPC_ERROR" });
    }
  });

  const cleanExit = async () => {
    await service.shutdown();
    process.exit(0);
  };
  process.on("SIGINT", cleanExit);
  process.on("SIGTERM", cleanExit);
  rl.on("close", async () => {
    await service.shutdown();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runStdioServer();
}
