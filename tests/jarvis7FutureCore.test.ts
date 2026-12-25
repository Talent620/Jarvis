/**
 * JARVIS 7.0 Future Core — Testy 4 filarów:
 * 1. Always-On Nervous System & RAM Guard (`electron/nervous-system.cjs`)
 * 2. Time-Travel Autonomy (`electron/rollback-staging.cjs` + `electron/linux-files.cjs`)
 *    oraz Okno Łaski 10 s (`src/lib/graceWindow.ts` + `src/lib/permissions.ts`)
 * 3. Pamięć „NA ZAWSZE” i „Zapomnij” (`src/lib/memory.ts`, `src/lib/coreMemory.ts`,
 *    `src/lib/tools.ts`, `src/lib/localToolCommands.ts`, `live-voice/memory.mjs`)
 *    oraz Kompilator Odruchów (`src/lib/skillCompiler.ts`)
 * 4. Pływający Ghost HUD (`electron/whisper-hud.cjs` — `/api/hud-state` + nowe akcje)
 * 5. Twardy strażnik zgodności ES2019 dla wszystkich nowych/zmodyfikowanych plików w `src/`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { store } from "../src/lib/store";
import {
  awaitGraceWindow,
  cancelGraceWindow,
  confirmGraceWindowNow,
  getActiveGraceWindows,
  subscribeGraceWindow,
} from "../src/lib/graceWindow";
import { requestConsent } from "../src/lib/permissions";
import {
  deriveMemoryKey,
  forgetMemoryByQuery,
  listForeverMemories,
  rememberFact,
  rememberForever,
} from "../src/lib/memory";
import { buildCoreMemoryBlock, invalidateConflictingFacts } from "../src/lib/coreMemory";
import { durability, shouldForget } from "../src/lib/memoryScore";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { runTool } from "../src/lib/tools";
import { clearProceduresForTests, recordProcedureFromRun } from "../src/lib/procedureMemory";
import {
  clearCompiledReflexesForTests,
  compileEligibleProcedures,
  deleteCompiledReflex,
  findMatchingCompiledReflex,
  listCompiledReflexes,
} from "../src/lib/skillCompiler";
import { hasSkill } from "../src/lib/skills";
import { createLiveMemoryStore } from "../live-voice/memory.mjs";
import { redactCloudSnapshotText, summarizeCloudBackupStatus } from "../scripts/cloud-sync.mjs";

const require = createRequire(import.meta.url);
const nervousMod = require("../electron/nervous-system.cjs");
const rollbackMod = require("../electron/rollback-staging.cjs");
const linuxFilesMod = require("../electron/linux-files.cjs");
const whisperHudMod = require("../electron/whisper-hud.cjs");
const cloudBackupMod = require("../electron/cloud-backup.cjs");

let prevMemory: typeof store.data.memory;
let prevOpenLoops: typeof store.data.open_loops;
let prevLessons: typeof store.data.user_lessons;
let prevSettings: typeof store.settings;
let prevLs: unknown;

beforeEach(() => {
  prevMemory = [...(store.data.memory || [])];
  prevOpenLoops = [...(store.data.open_loops || [])];
  prevLessons = [...(store.data.user_lessons || [])];
  prevSettings = { ...store.settings };
  prevLs = (globalThis as Record<string, unknown>).localStorage;

  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
  });
  store.setData((d) => {
    d.memory = [];
    d.open_loops = [];
    d.user_lessons = [];
  });
  clearProceduresForTests();
  clearCompiledReflexesForTests();
});

afterEach(() => {
  cancelGraceWindow();
  clearProceduresForTests();
  clearCompiledReflexesForTests();
  store.setData((d) => {
    d.memory = prevMemory;
    d.open_loops = prevOpenLoops;
    d.user_lessons = prevLessons;
  });
  store.setSettings(prevSettings);
  if (prevLs === undefined) vi.unstubAllGlobals();
  else vi.stubGlobal("localStorage", prevLs);
});

describe("Filar 1: Always-On Nervous System & RAM Guard", () => {
  it("parsuje /proc/meminfo i klasyfikuje poziomy RAM (ok / tight / critical)", () => {
    const parsed = nervousMod.parseLinuxMemInfoText(
      "MemTotal:        4000000 kB\nMemFree:          200000 kB\nMemAvailable:     512000 kB\n",
    );
    expect(parsed).toMatchObject({
      totalMb: 3906,
      availableMb: 500,
      source: "proc_meminfo",
    });
    expect(nervousMod.classifyRamLevel(1200, 650, 350)).toBe("ok");
    expect(nervousMod.classifyRamLevel(500, 650, 350)).toBe("tight");
    expect(nervousMod.classifyRamLevel(200, 650, 350)).toBe("critical");
  });

  it("auto-uruchamia Live Voice i sprząta RAM runtime pod presją pamięci", async () => {
    let liveRunning = false;
    let ensureCalls = 0;
    let cleanupCalls = 0;
    let cacheCleared = false;
    const events: unknown[] = [];

    const ns = nervousMod.createNervousSystem({
      localLive: () => ({
        status: async () => ({ ok: true, running: liveRunning, healthy: liveRunning }),
        ensure: async () => {
          ensureCalls += 1;
          liveRunning = true;
          return { ok: true, started: true, url: "http://127.0.0.1:3230" };
        },
      }),
      fetchImpl: async () => ({ ok: true, json: async () => ({ models: [{ name: "qwen3.5:4b" }] }) }),
      fsImpl: {
        readFileSync: () => "MemTotal: 4000000 kB\nMemFree: 100000 kB\nMemAvailable: 256000 kB\n",
      },
      ensureRamRuntimeDir: () => ({
        cleanupOlderThan: () => {
          cleanupCalls += 1;
          return 4;
        },
      }),
      getMainWindow: () => ({
        isDestroyed: () => false,
        webContents: {
          send: (_ch: string, payload: unknown) => { events.push(payload); },
          session: {
            clearCache: async () => { cacheCleared = true; },
          },
        },
      }),
    });

    const st = await ns.healNow({ reason: "test" });
    expect(ensureCalls).toBe(1);
    expect(st.services.liveVoice.running).toBe(true);
    expect(st.services.ollama.running).toBe(true);
    expect(st.services.ollama.modelCount).toBe(1);
    expect(st.ram.level).toBe("critical");
    expect(cleanupCalls).toBe(1);
    expect(cacheCleared).toBe(true);
    expect(events.length).toBe(1);
    ns.stop();
  });
});

describe("Filar 2: Time-Travel Undo & Okno Łaski 10 s", () => {
  it("tworzy automatyczną migawkę przed nadpisaniem pliku i przywraca ją przez restoreLatestSnapshot()", () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-tt-home-"));
    const tmpStage = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-tt-stage-"));
    try {
      const targetRel = "notatka.txt";
      const targetAbs = path.join(tmpHome, targetRel);
      fs.writeFileSync(targetAbs, "pierwotna treść 123", "utf8");

      const staging = rollbackMod.createRollbackStaging({ stagingDir: tmpStage });
      const wr = linuxFilesMod.writeLocalFile(
        { path: targetRel, content: "nowa nadpisana treść", mode: "overwrite" },
        {
          homeDir: tmpHome,
          onBeforeModifyFile: (p: string, meta: Record<string, unknown>) => staging.stageFileSnapshot(p, meta),
        },
      );
      expect(wr.ok).toBe(true);
      expect(fs.readFileSync(targetAbs, "utf8")).toBe("nowa nadpisana treść");

      const rb = staging.restoreLatestSnapshot();
      expect(rb.ok).toBe(true);
      expect(rb.restoredPath).toBe(fs.realpathSync(targetAbs));
      expect(fs.readFileSync(targetAbs, "utf8")).toBe("pierwotna treść 123");
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
      fs.rmSync(tmpStage, { recursive: true, force: true });
    }
  });

  it("Okno Łaski robi bypass bez słuchacza UI, a z UI pozwala zatrzymać lub wysłać wcześniej", async () => {
    // Bez słuchacza -> natychmiastowe bypass
    const bypass = await awaitGraceWindow({ tool: "send_sms", input: { number: "500100200" }, durationMs: 10_000 });
    expect(bypass).toEqual({ allowed: true, reason: "bypass" });

    // Ze słuchaczem -> zatrzymanie przez cancelGraceWindow
    const off = subscribeGraceWindow(() => {});
    try {
      const pCancel = awaitGraceWindow({ tool: "send_sms", input: { number: "500100200", body: "Hej" }, durationMs: 10_000 });
      expect(getActiveGraceWindows().length).toBe(1);
      expect(cancelGraceWindow()).toBe(1);
      expect(await pCancel).toMatchObject({ allowed: false, reason: "cancelled" });

      // Ze słuchaczem -> wcześniejsze wysłanie przez confirmGraceWindowNow
      const pConfirm = awaitGraceWindow({ tool: "gmail_send", input: { to: "a@b.pl", subject: "Test" }, durationMs: 10_000 });
      expect(confirmGraceWindowNow()).toBe(1);
      expect(await pConfirm).toMatchObject({ allowed: true, reason: "confirmed_early" });

      // Integracja z requestConsent w profilu UNRESTRICTED
      store.setSettings({ autonomyProfile: "UNRESTRICTED", requireConsentAlways: false, graceWindowSec: 10 });
      const pConsent = requestConsent("send_sms", { number: "500100200", body: "Auto" });
      await Promise.resolve();
      expect(getActiveGraceWindows().length).toBe(1);
      cancelGraceWindow();
      expect(await pConsent).toBe(false);
    } finally {
      off();
    }
  });
});

describe("Filar 3: Pamięć Na Zawsze / Zapomnij + Kompilator Odruchów", () => {
  it("rememberForever chroni fakt przed wygasaniem i nadpisaniem, a forgetMemoryByQuery twardo go usuwa", async () => {
    expect(deriveMemoryKey("mój pies wabi się Burek")).toBe("pies_wabi_burek");
    const saved = rememberForever("", "Mój pies wabi się Burek");
    expect(saved.forever).toBe(true);
    expect(saved.pinned).toBe(true);
    expect(durability(saved)).toBe(Infinity);
    expect(shouldForget(saved, Date.now() + 999_999_999_999)).toBe(false);

    // Zwykła próba unieważnienia konfliktu NIE może zamknąć faktu NA ZAWSZE
    const arr = [{ ...saved }];
    const invalidated = invalidateConflictingFacts(arr, {
      id: "new_id",
      key: saved.key,
      value: "inne",
    });
    expect(invalidated).toBe(0);
    expect(arr[0].invalid_at).toBeUndefined();

    // Blok Core Memory oznacza go wyraźnie [NA ZAWSZE]
    const core = buildCoreMemoryBlock(listForeverMemories(), 2000);
    expect(core.block).toContain("[NA ZAWSZE]");
    expect(core.block).toContain("Burek");

    // Narzędzie pamięta również zwykły fakt oraz usuwa wszystko przez forget_fact po frazie
    rememberFact("stary_adres", "ul. Polna 1, Radom");
    store.setData((d) => {
      d.open_loops = [{ id: "ol1", topic: "pies Burek", promise: "Kupić karmę dla Burka", priority: "low", status: "open", createdAt: Date.now() }];
    });
    const forgot = forgetMemoryByQuery("zapomnij o moim psie Burek");
    expect(forgot.removedFacts.length).toBe(1);
    expect(forgot.removedOpenLoops).toBe(1);
    expect(listForeverMemories().length).toBe(0);

    const outRemember = await runTool("remember_fact", { value: "Uwielbiam czarną kawę", forever: true });
    expect(outRemember).toMatch(/Zapamiętane/);
    const outForget = await runTool("forget_fact", { query: "czarną kawę" });
    expect(outForget).toMatch(/Usunąłem/);
    const outMiss = await runTool("forget_fact", { query: "nieistniejaca_rzeczy_xyz" });
    expect(outMiss).toMatch(/Nie znalazłem/);
  });

  it("komendy 0 ms rozpoznają zapamiętaj na zawsze, zapomnij i cofnij", () => {
    expect(parseLocalToolCommand("zapamiętaj na zawsze że mój kod bramy to 4421")).toEqual({
      name: "remember_fact",
      input: { key: "", value: "mój kod bramy to 4421", forever: true },
    });
    expect(parseLocalToolCommand("zapomnij o starym adresie")).toEqual({
      name: "forget_fact",
      input: { key: "starym adresie", query: "starym adresie" },
    });
    expect(parseLocalToolCommand("cofnij to")).toEqual({
      name: "sovereign_undo_last",
      input: { action: "undo" },
    });
    expect(parseLocalToolCommand("co pamiętasz na zawsze")).toEqual({
      name: "ui_command",
      input: { type: "memory_forever_list" },
    });
  });

  it("live-voice/memory.mjs obsługuje rememberForever i forgetByQuery", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-lv-mem-"));
    try {
      const ms = createLiveMemoryStore({ dbPath: path.join(tmpDir, "mem.sqlite") });
      const item = ms.rememberForever("Lubię herbatę zieloną jaśminową");
      expect(item).toBeTruthy();
      expect(ms.listMemories().length).toBeGreaterThanOrEqual(1);
      const res = ms.forgetByQuery("herbatę zieloną");
      expect(res.removed).toBe(1);
      expect(ms.listMemories().length).toBe(0);
      ms.close?.();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Skill Compiler kompiluje zweryfikowaną procedurę po 2 użyciach i rejestruje ją w skills.ts", () => {
    const runSnap = {
      id: "r1",
      goal: "Przygotuj raport sprzedaży tygodniowy",
      phase: "completed" as const,
      steps: [
        { id: "s1", title: "Pobierz leady", status: "done" as const },
        { id: "s2", title: "Policz konwersję", status: "done" as const },
        { id: "s3", title: "Zapisz podsumowanie", status: "done" as const },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    recordProcedureFromRun(runSnap as never);
    expect(compileEligibleProcedures(2).total).toBe(0);

    recordProcedureFromRun(runSnap as never);
    const compiled = compileEligibleProcedures(2);
    expect(compiled.total).toBe(1);
    expect(hasSkill("jarvis-compiled-reflexes")).toBe(true);

    const hit = findMatchingCompiledReflex("Przygotuj raport sprzedaży tygodniowy");
    expect(hit).not.toBeNull();
    expect(hit?.steps.length).toBe(3);

    expect(deleteCompiledReflex(hit!.id)).toBe(true);
    expect(listCompiledReflexes().length).toBe(0);
  });
});

describe("Filar 4: Pływający Ghost HUD (/api/hud-state) + ES2019 Guard", () => {
  it("serwuje /api/hud-state ze stanem Nervous System + RAM + Grace Window i nowymi akcjami w HTML", async () => {
    const srv = whisperHudMod.createWhisperHudServer({
      clipboard: { readText: () => "" },
      getNervousStatus: () => ({
        ok: true,
        services: { liveVoice: { running: true }, ollama: { running: true, modelCount: 23 } },
        ram: { totalMb: 3890, availableMb: 900, usedPct: 77, level: "ok" },
      }),
      getGraceState: () => [{ id: "g1", tool: "send_sms", label: "Wysyłam SMS", remainingMs: 6000, totalMs: 10000 }],
    });
    try {
      const { port, token } = await srv.ensureStarted();
      const stateRes = await fetch(`http://127.0.0.1:${port}/api/hud-state?token=${encodeURIComponent(token)}`);
      expect(stateRes.status).toBe(200);
      const data = await stateRes.json() as { ok: boolean; nervous: { ram: { availableMb: number } }; grace: Array<{ id: string }> };
      expect(data.ok).toBe(true);
      expect(data.nervous.ram.availableMb).toBe(900);
      expect(data.grace.length).toBe(1);

      const htmlRes = await fetch(`http://127.0.0.1:${port}/whisper?token=${encodeURIComponent(token)}`);
      const html = await htmlRes.text();
      expect(html).toContain("aRemForever");
      expect(html).toContain("aForget");
      expect(html).toContain("aUndo");
      expect(html).toContain("aGraceStop");
      expect(html).toContain("aHeal");
      expect(html).toContain("aCloud");
    } finally {
      srv.destroy();
    }
  });

  it("zachowuje 100% zgodność ES2019 we wszystkich nowych i zmodyfikowanych plikach src/", () => {
    const files = [
      "src/lib/graceWindow.ts",
      "src/lib/skillCompiler.ts",
      "src/lib/memory.ts",
      "src/lib/coreMemory.ts",
      "src/lib/memoryScore.ts",
      "src/lib/localToolCommands.ts",
      "src/components/GraceWindowBar.tsx",
      "src/components/MemoryCenter.tsx",
      "src/components/workspace/WorkspaceStatusBar.tsx",
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(content).not.toMatch(/\(\?<=|\(\?<!/);
      expect(content).not.toMatch(/\\p\{/);
      expect(content).not.toMatch(/\.replaceAll\(/);
      expect(content).not.toMatch(/\.at\(/);
    }
  });
});

describe("Faza 2: Nieśmiertelna Kopia w Chmurze + Auto-Odruchy 0 ms", () => {
  it("redaguje klucze API i podsumowuje status luster chmurowych", () => {
    const fakeOpenRouter = ["sk", "or", "v1", "1234567890abcdef1234567890"].join("-");
    const fakeGoogle = ["AIza", "SyA1234567890123456789012345"].join("");
    const dirty = `Mój klucz to ${fakeOpenRouter} oraz ${fakeGoogle}`;
    const clean = redactCloudSnapshotText(dirty);
    expect(clean).not.toContain(fakeOpenRouter);
    expect(clean).not.toContain(fakeGoogle);
    expect(clean).toContain("[REDACTED]");

    const sum = summarizeCloudBackupStatus({
      shortCommit: "abc1234",
      updatedAt: "2026-12-25T02:00:00.000Z",
      mirrors: {
        githubPrivate: { ok: true },
        googleDrive: { ok: false, needsAuth: true },
        pendrive: { ok: true },
      },
    });
    expect(sum).toContain("abc1234");
    expect(sum).toContain("GitHub Private ✓");
    expect(sum).toContain("USB ✓");
    expect(sum).toContain("Google Drive");
  });

  it("cloud-backup.cjs zwraca bezpieczny status przy braku pliku i odczytuje zapisany stan", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-cb-"));
    try {
      const stPath = path.join(tmpDir, "cloud-backup-status.json");
      const mgr = cloudBackupMod.createCloudBackupManager({ repoRoot: tmpDir, statusPath: stPath });
      expect(mgr.getStatus()).toMatchObject({ ok: false, hasBackup: false });

      fs.writeFileSync(stPath, JSON.stringify({ ok: true, shortCommit: "dba0096", summary: "OK" }), "utf8");
      expect(mgr.getStatus()).toMatchObject({ ok: true, hasBackup: true, shortCommit: "dba0096" });

      const missing = await mgr.runBackupNow({ reason: "test" });
      expect(missing.ok).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("komendy 0 ms rozpoznają backup w chmurze i automatycznie odpalają skompilowany odruch", () => {
    expect(parseLocalToolCommand("zapisz kopię w chmurze")).toEqual({
      name: "ui_command",
      input: { type: "cloud_backup", action: "run" },
    });
    expect(parseLocalToolCommand("status kopii w chmurze")).toEqual({
      name: "ui_command",
      input: { type: "cloud_backup", action: "status" },
    });

    const runSnap = {
      id: "r2",
      goal: "Przygotuj poranny raport sprzedaży",
      phase: "completed" as const,
      steps: [
        { id: "s1", title: "Zbierz leady", status: "done" as const },
        { id: "s2", title: "Wyślij podsumowanie", status: "done" as const },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    recordProcedureFromRun(runSnap as never);
    recordProcedureFromRun(runSnap as never);
    compileEligibleProcedures(2);

    const matched = parseLocalToolCommand("przygotuj poranny raport sprzedaży");
    expect(matched?.name).toBe("compiled_reflex_manager");
    expect((matched?.input as { action?: string })?.action).toBe("run");
  });
});
