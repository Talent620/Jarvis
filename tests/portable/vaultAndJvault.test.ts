/**
 * JARVIS Omni-Owner v3 (Etap P2) — Testy Przenośnego Sejfu (AES-256-GCM + async scrypt),
 * Panic Lock (AbortController + zerowanie buforów) oraz Kapsuły Ratunkowej .jvault.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ensureLayout, initPortableRoot } from "../../portable/core/paths.mjs";
import { createVault } from "../../portable/core/vault.mjs";
import { exportCapsule, restoreCapsule, verifyCapsuleRestore } from "../../portable/core/jvault.mjs";
import { closeAllDbs, openSerializedDb } from "../../portable/core/sqliteQueue.mjs";

const FAST_TEST_KDF = { N: 1024, r: 8, p: 1, maxmem: 16 * 1024 * 1024 };

describe("P2 — Portable Secret Vault i Kapsuła Ratunkowa .jvault", () => {
  let tmpDirs: string[] = [];

  function makeTmp(prefix = "jarvis-p2-"): string {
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

  it("1. sejf szyfruje klucze AES-256-GCM, odtwarza po restarcie i nigdy nie zwraca sekretu w status()", async () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const v1 = createVault(root, { kdf: FAST_TEST_KDF });
    expect(v1.status().initialized).toBe(false);
    await v1.initialize("SuperTajneHaslo#2026");
    await v1.setSecret("api.groq", "gsk_test_9988776655");

    const stJson = JSON.stringify(v1.status());
    expect(stJson).not.toContain("gsk_test_9988776655");
    expect(v1.listSecretNames()).toEqual(["api.groq"]);

    // Sprawdź zawartość secrets.jvs na dysku — brak jawnego tekstu klucza
    const rawFile = fs.readFileSync(path.join(root, "vault", "secrets.jvs"), "utf8");
    expect(rawFile).not.toContain("gsk_test_9988776655");

    v1.lock();
    expect(v1.status().unlocked).toBe(false);

    // „Restart” — nowa instancja sejfu
    const v2 = createVault(root);
    await v2.unlock("SuperTajneHaslo#2026");
    let captured = "";
    await v2.getSecretForUse("api.groq", (buf: Buffer) => {
      captured = buf.toString("utf8");
    });
    expect(captured).toBe("gsk_test_9988776655");
  });

  it("2. błędne hasło odrzuca odblokowanie z kodem VAULT_BAD_PASSWORD bez wycieku sekretu", async () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const v1 = createVault(root, { kdf: FAST_TEST_KDF });
    await v1.initialize("HasloWlasne#123");
    v1.lock();

    try {
      await v1.unlock("ZleHaslo!999");
      throw new Error("Oczekiwano odrzucenia złego hasła");
    } catch (e) {
      expect((e as { code?: string }).code).toBe("VAULT_BAD_PASSWORD");
    }
    expect(v1.status().unlocked).toBe(false);
  });

  it("3. panicLock zamyka sejf, przerywa zarejestrowane AbortControllery i zeruje aktywne bufory", async () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const v = createVault(root, { kdf: FAST_TEST_KDF });
    await v.initialize("HasloPanic#2026");
    await v.setSecret("api.gemini", "AIzaSyTestSecretKeyForPanicLock");

    const extCtrl = new AbortController();
    v.registerAbortable(extCtrl);
    let insideAborted = false;
    let leakedAfterZero: Buffer | null = null;

    await v.getSecretForUse("api.gemini", (buf: Buffer, { signal }: { signal: AbortSignal }) => {
      leakedAfterZero = buf;
      const panicRes = v.panicLock();
      expect(panicRes.locked).toBe(true);
      expect(panicRes.aborted).toBeGreaterThanOrEqual(1);
      insideAborted = signal.aborted;
    });

    expect(insideAborted).toBe(true);
    expect(extCtrl.signal.aborted).toBe(true);
    expect(v.status().unlocked).toBe(false);
    expect(Array.from(leakedAfterZero!).every((b) => b === 0)).toBe(true);
  });

  it("4. kapsuła .jvault wykonuje spójny snapshot SQLite, weryfikuje PRAGMA integrity_check, odtwarza i wykrywa uszkodzony bajt", async () => {
    const root = makeTmp();
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    const dbPath = path.join(root, "profile", "brain.sqlite");
    const db = openSerializedDb(dbPath, { fsType: "ext4" });
    await db.exec("CREATE TABLE facts (id INTEGER PRIMARY KEY, txt TEXT)");
    await db.run("INSERT INTO facts (txt) VALUES (?)", "IRFZ44N PWM test");

    const v = createVault(root, { kdf: FAST_TEST_KDF });
    await v.initialize("SejfHaslo123");
    await v.setSecret("api.openrouter", "sk-or-v1-test");

    const capsuleOut = path.join(makeTmp("jarvis-cap-"), "backup.jvault");
    const exp = await exportCapsule({
      root,
      dbFiles: [dbPath],
      extraFiles: [path.join(root, "vault", "secrets.jvs")],
      fullProfile: false,
      password: "KapsulaHaslo#2026",
      outPath: capsuleOut,
      kdf: FAST_TEST_KDF,
    });
    expect(exp.ok).toBe(true);
    expect(exp.entries).toHaveLength(2);
    expect(fs.readFileSync(capsuleOut).toString("utf8")).not.toContain("KapsulaHaslo#2026");

    const ver = await verifyCapsuleRestore({ capsulePath: capsuleOut, password: "KapsulaHaslo#2026" });
    expect(ver.ok).toBe(true);
    expect(ver.checks[0].integrity).toBe("ok");

    const restoreDir = path.join(makeTmp("jarvis-rest-"), "out");
    const rest = await restoreCapsule({ capsulePath: capsuleOut, password: "KapsulaHaslo#2026", targetDir: restoreDir });
    expect(rest.ok).toBe(true);
    expect(fs.existsSync(path.join(restoreDir, "vault", "secrets.jvs"))).toBe(true);

    // Wykrycie manipulacji / uszkodzenia 1 bajtu w kapsule
    const raw = fs.readFileSync(capsuleOut);
    raw[raw.length - 5] ^= 0xff;
    fs.writeFileSync(capsuleOut, raw);
    await expect(verifyCapsuleRestore({ capsulePath: capsuleOut, password: "KapsulaHaslo#2026" })).rejects.toThrow();
  });

  it("5. round-trip pełnego profilu (fullProfile=true): pakuje SQLite, ustawienia, backlog, pomija node_modules/worktrees i odtwarza bitowo", async () => {
    const root = makeTmp("jarvis-full-");
    initPortableRoot(root, { ownerProfileId: "artur" });
    ensureLayout(root);

    // 1) Niepusta baza SQLite z danymi worldGraph / experienceMemory / tasks
    const brainDbPath = path.join(root, "profile", "world-brain.sqlite");
    const db = openSerializedDb(brainDbPath, { fsType: "ext4" });
    await db.exec("CREATE TABLE world_entities (id TEXT PRIMARY KEY, name TEXT)");
    await db.exec("CREATE TABLE experience_scars (id INTEGER PRIMARY KEY, symptom TEXT)");
    await db.run("INSERT INTO world_entities (id, name) VALUES (?, ?)", "optiplex", "Dell OptiPlex 7010");
    await db.run("INSERT INTO experience_scars (symptom) VALUES (?)", "E429 rate limit Groq");

    // 2) Ustawienia, sejf, backlog Forge
    const prefsPath = path.join(root, "profile", "prefs", "integrations.json");
    fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
    const prefsBuf = Buffer.from(JSON.stringify({ v: 1, mode: "zero-cost", items: { mcp: { state: "CONNECTED" } } }, null, 2), "utf8");
    fs.writeFileSync(prefsPath, prefsBuf);

    const backlogPath = path.join(root, "FORGE_BACKLOG.md");
    const backlogBuf = Buffer.from("# Forge Backlog\n- [TODO] Naprawić kaskadę 429\n", "utf8");
    fs.writeFileSync(backlogPath, backlogBuf);

    const v = createVault(root, { kdf: FAST_TEST_KDF });
    await v.initialize("PelnaKapsula#2026");
    await v.setSecret("api.gemini", "AIza" + "FakeRoundTripKey123456");

    // 3) Katalogi ciężkie/tymczasowe, które MUSZĄ zostać pominięte
    fs.mkdirSync(path.join(root, "node_modules", "heavy-pkg"), { recursive: true });
    fs.writeFileSync(path.join(root, "node_modules", "heavy-pkg", "index.js"), "x".repeat(50000));
    fs.mkdirSync(path.join(root, ".jarvis", "worktrees", "live-1"), { recursive: true });
    fs.writeFileSync(path.join(root, ".jarvis", "worktrees", "live-1", "temp.ts"), "const x = 1;");
    fs.writeFileSync(path.join(root, "cache", "temp-cache.bin"), Buffer.alloc(16000, 7));

    const capsuleOut = path.join(makeTmp("jarvis-cap-full-"), "full-profile.jvault");
    const pass = "SuperTajneHasloPelne#2026";
    const exp = await exportCapsule({
      root,
      password: pass,
      outPath: capsuleOut,
      kdf: FAST_TEST_KDF,
    });

    expect(exp.ok).toBe(true);
    expect(exp.size).toBeGreaterThan(1024);
    const names = exp.entries.map((e: { name: string }) => e.name);
    expect(names).toContain("profile/world-brain.sqlite");
    expect(names).toContain("profile/prefs/integrations.json");
    expect(names).toContain("FORGE_BACKLOG.md");
    expect(names).toContain("vault/secrets.jvs");
    expect(names.some((n: string) => n.includes("node_modules") || n.includes("worktrees") || n.includes("temp-cache"))).toBe(false);
    expect(fs.readFileSync(capsuleOut).includes(Buffer.from(pass, "utf8"))).toBe(false);

    const ver = await verifyCapsuleRestore({ capsulePath: capsuleOut, password: pass });
    expect(ver.ok).toBe(true);

    const restoreDir = path.join(makeTmp("jarvis-rest-full-"), "restored");
    await restoreCapsule({ capsulePath: capsuleOut, password: pass, targetDir: restoreDir });

    expect(Buffer.compare(fs.readFileSync(path.join(restoreDir, "profile", "prefs", "integrations.json")), prefsBuf)).toBe(0);
    expect(Buffer.compare(fs.readFileSync(path.join(restoreDir, "FORGE_BACKLOG.md")), backlogBuf)).toBe(0);

    const restoredDb = openSerializedDb(path.join(restoreDir, "profile", "world-brain.sqlite"), { fsType: "ext4" });
    const ent = await restoredDb.get("SELECT name FROM world_entities WHERE id = ?", "optiplex");
    const scar = await restoredDb.get("SELECT symptom FROM experience_scars WHERE id = 1");
    expect(ent?.name).toBe("Dell OptiPlex 7010");
    expect(scar?.symptom).toBe("E429 rate limit Groq");
  });
});
