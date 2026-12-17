/**
 * JARVIS Omni-Owner v3 (Etap P1) — Testy Portable USB Core, Profile Lease,
 * Single-Writer SQLite Queue, Migracji A/B, Unplug Guard i izolacji hosta Electron.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  MARKER_FILE,
  computeHostId,
  detectPortableRoot,
  ensureLayout,
  hostUri,
  initPortableRoot,
  parseHostUri,
  probeMount,
  resolveJarvisUri,
  runCapabilityProbe,
  toJarvisUri,
} from "../../portable/core/paths.mjs";
import {
  LEASE_STATES,
  acquireLease,
  heartbeatLease,
  inspectLease,
  readBootId,
  recoverLease,
  releaseLease,
} from "../../portable/core/lease.mjs";
import {
  chooseJournalMode,
  closeAllDbs,
  openSerializedDb,
} from "../../portable/core/sqliteQueue.mjs";
import {
  PROFILE_SCHEMA_VERSION,
  applyMigrations,
  assertAdditive,
  checkCompatibility,
  readProfileMeta,
} from "../../portable/core/migrations.mjs";
import { UNPLUG_STATES, createUnplugGuard } from "../../portable/core/unplugGuard.mjs";

const require = createRequire(import.meta.url);
const portableHost = require("../../electron/portable-host.cjs");

describe("P1 — Portable USB Core, Profile Lease, Single-Writer SQLite i Izolacja Hosta", () => {
  let tmpDirs: string[] = [];

  function makeTmp(prefix = "jarvis-p1-"): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tmpDirs.push(d);
    return d;
  }

  beforeEach(() => {
    tmpDirs = [];
  });

  afterEach(async () => {
    await closeAllDbs();
    for (const d of tmpDirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  function expectCode(fn: () => unknown, code: string): void {
    try {
      fn();
      throw new Error(`Oczekiwano błędu ${code}, ale nie został rzucony`);
    } catch (e) {
      expect((e as { code?: string }).code).toBe(code);
    }
  }

  it("1. initPortableRoot i ensureLayout tworzą strukturę z markerem i odmawiają bez markera", () => {
    const root = makeTmp();
    expectCode(() => ensureLayout(root), "PORTABLE_ROOT_MISSING");

    const initRes = initPortableRoot(root, { ownerProfileId: "artur-main" });
    expect(initRes.marker.ownerProfileId).toBe("artur-main");
    expect(fs.existsSync(path.join(root, MARKER_FILE))).toBe(true);

    const layout = ensureLayout(root);
    expect(layout.dirs.length).toBeGreaterThanOrEqual(8);
    expect(fs.existsSync(path.join(root, "vault"))).toBe(true);
    expect(fs.existsSync(path.join(root, "profile"))).toBe(true);
  });

  it("2. detectPortableRoot rozpoznaje katalog nadrzędny po znaczniku oraz zmienną środowiskową", () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur-env" });
    const nested = path.join(root, "app", "sub");
    fs.mkdirSync(nested, { recursive: true });

    const byAncestor = detectPortableRoot({ startDir: nested, env: {} });
    expect(byAncestor.root).toBe(fs.realpathSync(root));
    expect(byAncestor.source).toBe("marker");

    const byEnv = detectPortableRoot({ env: { JARVIS_PORTABLE_ROOT: root } });
    expect(byEnv.root).toBe(fs.realpathSync(root));
    expect(byEnv.source).toBe("env");
  });

  it("3. PortablePathResolver blokuje .. traversal, ścieżki absolutne i ucieczkę przez symlinki", () => {
    const root = makeTmp();
    const outside = makeTmp("jarvis-out-");
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const abs = resolveJarvisUri(root, "jarvis://profile/world.sqlite");
    expect(abs).toBe(path.join(fs.realpathSync(root), "profile", "world.sqlite"));
    expect(toJarvisUri(root, abs)).toBe("jarvis://profile/world.sqlite");

    expectCode(() => resolveJarvisUri(root, "jarvis://../etc/passwd"), "PATH_TRAVERSAL_BLOCKED");
    expect(() => resolveJarvisUri(root, "jarvis:///etc/passwd")).toThrow();
    expect(() => toJarvisUri(root, "/etc/passwd")).toThrow();

    const symPath = path.join(root, "cache", "escape-link");
    fs.symlinkSync(outside, symPath);
    expectCode(() => resolveJarvisUri(root, "jarvis://cache/escape-link/secret.txt"), "SYMLINK_ESCAPE_BLOCKED");
  });

  it("4. hostUri / parseHostUri poprawnie wiążą ścieżki projektów na hoście oraz computeHostId jest zgodny z CJS", () => {
    const idJs = computeHostId({ machineId: "abc-123", hostname: "OptiPlex-7010" });
    const idCjs = portableHost.computeHostIdSync({ machineId: "abc-123", hostname: "optiplex-7010" });
    expect(idJs).toBe(idCjs);
    expect(idJs).toHaveLength(16);

    const uri = hostUri(idJs, "/home/ubuntu/Jarvis-latest");
    expect(uri).toBe(`host://${idJs}/home/ubuntu/Jarvis-latest`);
    const parsed = parseHostUri(uri);
    expect(parsed.hostId).toBe(idJs);
    expect(parsed.path).toBe("/home/ubuntu/Jarvis-latest");
  });

  it("5. probeMount i runCapabilityProbe wykonują jednorazowe testy na USB i sprzątają cache", () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const mount = probeMount(root);
    expect(typeof mount.fsType).toBe("string");
    expect(mount.readOnly).toBe(false);
    expect(mount.walAllowed).toBe(true);

    const probe = runCapabilityProbe(root);
    expect(probe.ok).toBe(true);
    expect(probe.results.write.ok).toBe(true);
    expect(probe.results.rename.ok).toBe(true);
    expect(probe.results.lockExclusive.ok).toBe(true);
    expect(probe.results.sqliteWal.ok).toBe(true);

    const leftover = fs.readdirSync(path.join(root, "cache")).filter((n) => n.indexOf(".probe-") === 0);
    expect(leftover).toHaveLength(0);
  });

  it("6. PortableProfileLease: odmawia równoległej dzierżawy przy żywym procesie i pozwala na heartbeat + release", () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const acq = acquireLease(root, { ownerProfileId: "artur", hostId: "h1", sessionId: "s1" });
    expect(acq.ok).toBe(true);
    expect(acq.state).toBe(LEASE_STATES.HELD_BY_SELF);
    expect(inspectLease(root).state).toBe(LEASE_STATES.HELD_BY_SELF);

    const hb = heartbeatLease(root, { sessionId: "s1" });
    expect(hb.ok).toBe(true);

    // Symulacja drugiego żywego PID w tym samym systemie — odmowa LEASE_HELD
    const otherSys = {
      pid: () => 999991,
      bootId: () => acq.lease.boot_id,
      isAlive: (pid: number) => pid === process.pid,
      startTime: (pid: number) => (pid === process.pid ? acq.lease.process_start_time : 777),
    };
    expect(inspectLease(root, { sys: otherSys }).state).toBe(LEASE_STATES.HELD_LIVE);
    expectCode(() => acquireLease(root, { ownerProfileId: "artur", sys: otherSys }), "LEASE_HELD");

    const rel = releaseLease(root);
    expect(rel.released).toBe(true);
    expect(inspectLease(root).state).toBe(LEASE_STATES.FREE);
  });

  it("7. PortableProfileLease odróżnia STALE_VERIFIED (martwy PID, ten sam boot_id) od UNCERTAIN (inny boot/host)", () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    // Zapisz dzierżawę z nieżyjącym PID na tym samym boot_id -> STALE_VERIFIED
    const leaseFile = path.join(root, "profile", ".lease.json");
    const sameBoot = readBootId();
    fs.writeFileSync(
      leaseFile,
      JSON.stringify({
        owner_profile_id: "artur",
        host_id: "h1",
        process_id: 999998,
        process_start_time: 100,
        boot_id: sameBoot,
        session_id: "dead",
        heartbeat_timestamp: new Date().toISOString(),
        lease_state: "HELD",
      }),
    );
    expect(
      inspectLease(root, {
        sys: { pid: () => process.pid, bootId: () => sameBoot, startTime: () => 200, isAlive: () => false },
      }).state,
    ).toBe(LEASE_STATES.STALE_VERIFIED);

    // Zapisz dzierżawę z innego boot_id/hosta -> UNCERTAIN, nie wolno zerwać automatycznie!
    fs.writeFileSync(
      leaseFile,
      JSON.stringify({
        owner_profile_id: "artur",
        host_id: "inny-komputer",
        process_id: 4242,
        process_start_time: 100,
        boot_id: "inny-boot-id",
        session_id: "other",
        heartbeat_timestamp: new Date().toISOString(),
        lease_state: "HELD",
      }),
    );
    expect(inspectLease(root).state).toBe(LEASE_STATES.UNCERTAIN);
    expectCode(() => acquireLease(root), "LEASE_UNCERTAIN");
    expectCode(() => recoverLease(root, { ownerConfirmed: false }), "LEASE_RECOVERY_REQUIRES_OWNER");

    const rec = recoverLease(root, { ownerConfirmed: true, ownerProfileId: "artur" });
    expect(rec.ok).toBe(true);
    expect(rec.archived).toBeTruthy();
  });

  it("8. applyPortableHostPaths separuje userData i sessionData per host oraz kopiuje Local Storage bez SingletonLock/GPUCache", () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    // Symuluj poprzedni host z Local Storage, GPUCache i SingletonLock
    const oldBase = path.join(root, "cache", "hosts", "oldhost1234567890");
    fs.mkdirSync(path.join(oldBase, "sessionData", "Local Storage", "leveldb"), { recursive: true });
    fs.writeFileSync(path.join(oldBase, "sessionData", "Local Storage", "leveldb", "0001.log"), "stan-artura");
    fs.mkdirSync(path.join(oldBase, "userData", "GPUCache"), { recursive: true });
    fs.writeFileSync(path.join(oldBase, "userData", "GPUCache", "shader.bin"), "cache");
    fs.writeFileSync(path.join(oldBase, "userData", "SingletonLock"), "lock");

    const pathsSet: Record<string, string> = { userData: makeTmp("def-ud-") };
    const fakeApp = {
      getPath: (k: string) => pathsSet[k] || "",
      setPath: (k: string, v: string) => {
        pathsSet[k] = v;
      },
    };
    const res = portableHost.applyPortableHostPaths(fakeApp, {
      appDir: root,
      env: { JARVIS_PORTABLE_ROOT: root },
    });
    expect(res.active).toBe(true);
    expect(res.userDataDir).not.toBe(res.sessionDataDir);
    expect(pathsSet.userData).toBe(res.userDataDir);
    expect(pathsSet.sessionData).toBe(res.sessionDataDir);
    expect(fs.existsSync(path.join(res.sessionDataDir, "Local Storage", "leveldb", "0001.log"))).toBe(true);
    expect(fs.existsSync(path.join(res.userDataDir, "SingletonLock"))).toBe(false);
    expect(fs.existsSync(path.join(res.userDataDir, "GPUCache"))).toBe(false);
  });

  it("9. Single-Writer SQLite Queue serializuje równoległe zapisy, wymusza DELETE na sieciowych FS i wspiera transakcje", async () => {
    expect(chooseJournalMode("ext4")).toBe("WAL");
    expect(chooseJournalMode("nfs4")).toBe("DELETE");
    expect(chooseJournalMode("cifs")).toBe("DELETE");

    const dir = makeTmp();
    const nfsDb = openSerializedDb(path.join(dir, "net.sqlite"), { fsType: "nfs" });
    expect(nfsDb.journalMode).toBe("delete");
    await nfsDb.close();

    const dbPath = path.join(dir, "main.sqlite");
    const db = openSerializedDb(dbPath, { fsType: "ext4" });
    expect(db.journalMode).toBe("wal");
    await db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, val TEXT)");

    await Promise.all(
      Array.from({ length: 12 }, (_, idx) => db.run("INSERT INTO items (val) VALUES (?)", `row-${idx}`)),
    );
    const countRow = (await db.get("SELECT COUNT(*) AS c FROM items")) as { c: number };
    expect(countRow.c).toBe(12);

    await expect(
      db.transaction((tx) => {
        tx.run("INSERT INTO items (val) VALUES (?)", "rollback-me");
        throw new Error("FORCE_ROLLBACK");
      }),
    ).rejects.toThrow(/FORCE_ROLLBACK/);
    const afterRollback = (await db.get("SELECT COUNT(*) AS c FROM items")) as { c: number };
    expect(afterRollback.c).toBe(12);
  });

  it("10. migrations.mjs wymusza addytywność, tworzy backup() przed migracją i sprawdza kompatybilność A/B", async () => {
    expectCode(() => assertAdditive({ id: "bad", sql: "DROP TABLE items" }), "MIGRATION_NOT_ADDITIVE");
    const dir = makeTmp();
    const db = openSerializedDb(path.join(dir, "prof.sqlite"), { fsType: "ext4" });
    const res = await applyMigrations(
      db,
      [
        {
          id: "001_init_notes",
          version: PROFILE_SCHEMA_VERSION,
          minimumAppVersion: "3.0.0",
          sql: "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT)",
        },
      ],
      { appVersion: "3.0.0", backupDir: path.join(dir, "bak") },
    );
    expect(res.toVersion).toBe(PROFILE_SCHEMA_VERSION);
    expect(fs.existsSync(res.backupPath!)).toBe(true);

    const meta = await readProfileMeta(db);
    expect(checkCompatibility(meta, "3.0.0").compatible).toBe(true);
    expect(checkCompatibility(meta, "2.9.0").compatible).toBe(false);
  });

  it("11. unplugGuard po zniknięciu markera zawiesza zapisy, blokuje sejf i NIE odtwarza pustego profilu", async () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    const calls: string[] = [];
    const guard = createUnplugGuard({
      root,
      hooks: {
        suspendWrites: () => calls.push("suspendWrites"),
        lockVault: () => calls.push("lockVault"),
      },
      onUnplug: () => calls.push("onUnplug"),
    });

    await guard.check();
    expect(guard.state).toBe(UNPLUG_STATES.ARMED);

    fs.unlinkSync(path.join(root, MARKER_FILE));
    await guard.check();
    expect(guard.state).toBe(UNPLUG_STATES.UNPLUGGED);
    expect(calls).toEqual(["suspendWrites", "lockVault", "onUnplug"]);
    expect(fs.existsSync(path.join(root, MARKER_FILE))).toBe(false);
  });
});
