import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { createProjectsLedger } from "../forge/projects-ledger.mjs";
import { runSupervisorReviewCycle } from "../forge/supervisor-critic.mjs";
import { createForgeServer } from "../forge/server.mjs";
import { createProviderPool } from "../forge/providers.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function makeTempRepo(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-proj-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.email", "test@jarvis.local"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "JARVIS Proj Test"], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
  return dir;
}

describe("Forge 15.0 — Rejestr Projektów, Autonomiczna Checklista i Potwierdzenia Nadzorcy", () => {
  it("weryfikuje wszystkie 5 wbudowanych projektów na rzeczywistym repozytorium JARVIS (brak martwych sond)", () => {
    const ledger = createProjectsLedger({ repoRoot: REPO_ROOT });
    const snap = ledger.getProjectsSnapshot();
    expect(snap.ok).toBe(true);
    expect(snap.projects.length).toBeGreaterThanOrEqual(5);
    expect(snap.summary.completedChecklistItems).toBeGreaterThanOrEqual(6);
    expect(snap.summary.overallPct).toBeGreaterThanOrEqual(50);

    const voice = snap.projects.find((p: { id: string }) => p.id === "proj_voice_cinema_duplex");
    expect(voice).toBeTruthy();
    expect(voice.whatIsDonePl.length).toBeGreaterThan(10);
    expect(voice.doesItWorkPl.length).toBeGreaterThan(10);
    expect(voice.whatIsLeftPl.length).toBeGreaterThan(10);
    const voiceStop = voice.checklist.find((i: { id: string }) => i.id === "vcd_voice_stop");
    expect(voiceStop.status).toBe("VERIFIED_DONE");
    expect(voiceStop.progressPct).toBe(100);
  });

  it("autonomicznie odhacza częściowy i pełny postęp własnego projektu i zachowuje wcześniej potwierdzone notatki", async () => {
    const repo = makeTempRepo({ "README.md": "# test\n" });
    try {
      const ledger = createProjectsLedger({ repoRoot: repo });
      const fakeTasks: Array<{ id: string; title: string; status: string; category: string; lastCommitSha?: string | null }> = [];
      const created = ledger.createProject({
        title: "Asystent budżetu",
        descriptionPl: "Parser kwot PLN\nRaport tygodniowy",
        autoEnqueue: true,
        enqueueTaskFn: (p: { title: string; category: string }) => {
          const id = `custom_t_${fakeTasks.length + 1}`;
          const task = { id, title: p.title, category: p.category, status: "PENDING", lastCommitSha: null };
          fakeTasks.push(task);
          return { ok: true, task };
        },
      });
      expect(created.ok).toBe(true);
      const pid = created.project.id;
      expect(created.project.checklist.length).toBe(2);
      expect(created.project.overallProgressPct).toBe(0);

      // 1) Pierwsze zadanie gotowe -> częściowy postęp 50%
      fakeTasks[0].status = "COMPLETED";
      fakeTasks[0].lastCommitSha = "abc1234";
      const snapMid = ledger.getProjectsSnapshot({ allTasks: fakeTasks });
      const midProj = snapMid.projects.find((p: { id: string }) => p.id === pid);
      expect(midProj.overallProgressPct).toBe(50);
      expect(midProj.workingStatus).toBe("PARTIAL_WORKS");
      expect(midProj.confirmedNotes.some((n: { milestoneKey: string }) => n.milestoneKey.includes("abc1234"))).toBe(true);

      // 2) Drugie zadanie gotowe + Agent Kontrolujący -> 100% WORKS_VERIFIED + zachowane wcześniejsze notatki
      fakeTasks[1].status = "COMPLETED";
      fakeTasks[1].lastCommitSha = "def5678";
      const verified = await ledger.runControllingAgentVerification({
        projectId: pid,
        providerPool: null,
        allTasks: fakeTasks,
        runVitestProbe: false,
      });
      expect(verified.ok).toBe(true);
      const finalProj = verified.snapshot.projects.find((p: { id: string }) => p.id === pid);
      expect(finalProj.overallProgressPct).toBe(100);
      expect(finalProj.workingStatus).toBe("WORKS_VERIFIED");
      expect(finalProj.confirmedNotes.some((n: { milestoneKey: string }) => n.milestoneKey.includes("abc1234"))).toBe(true);
      expect(finalProj.confirmedNotes.some((n: { milestoneKey: string }) => n.milestoneKey.includes("def5678"))).toBe(true);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it("obsługuje endpointy HTTP /api/projects, /api/projects/item i /api/projects/verify", async () => {
    const repo = makeTempRepo({ "README.md": "# api test\n" });
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-proj-rt-"));
    const pool = createProviderPool({ env: {}, runtimeKeys: {} });
    const srv = createForgeServer({
      host: "127.0.0.1",
      port: 0,
      defaultRepoRoot: repo,
      runtimeDir,
      providerPool: pool,
    });
    const started = await srv.start();
    const hdr = { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` };
    try {
      const rGet = await fetch(`${started.url}/api/projects`, { headers: hdr });
      expect(rGet.status).toBe(200);
      const dataGet = await rGet.json();
      expect(dataGet.ok).toBe(true);
      expect(dataGet.projects.length).toBeGreaterThanOrEqual(5);

      const rCreate = await fetch(`${started.url}/api/projects`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          title: "Nowy projekt API",
          descriptionPl: "Moduł A\nModuł B",
          autoEnqueue: true,
        }),
      });
      expect(rCreate.status).toBe(201);
      const dataCreate = await rCreate.json();
      expect(dataCreate.ok).toBe(true);
      const pid = dataCreate.project.id;

      const rItem = await fetch(`${started.url}/api/projects/item`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({ projectId: pid, titlePl: "Dodatkowe życzenie", kind: "wish", autoEnqueue: true }),
      });
      expect(rItem.status).toBe(201);

      const rVer = await fetch(`${started.url}/api/projects/verify`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({ projectId: pid, runVitestProbe: false }),
      });
      expect(rVer.status).toBe(200);
      const dataVer = await rVer.json();
      expect(dataVer.ok).toBe(true);
      expect(dataVer.verifiedCount).toBe(1);
    } finally {
      await srv.close();
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(runtimeDir, { recursive: true, force: true });
    }
  });

  it("obsługuje wspólny notatnik Co·Gdzie·Jak, statusy zielone i blokuje duplikaty u Nadzorcy oraz w kolejce 24/7", async () => {
    const repo = makeTempRepo({
      "README.md": "# dup test\n",
      "src/lib/voiceHelper.ts": "export function parseVoiceStop() { return true; }\n",
      "tests/voiceHelper.test.ts": "import { describe, expect, it } from 'vitest';\ndescribe('v', () => { it('ok', () => { expect(true).toBe(true); }); });\n",
    });
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-nb-rt-"));
    const pool = createProviderPool({ env: {}, runtimeKeys: {} });
    const srv = createForgeServer({
      host: "127.0.0.1",
      port: 0,
      defaultRepoRoot: repo,
      runtimeDir,
      providerPool: pool,
    });
    const started = await srv.start();
    const hdr = { "Content-Type": "application/json", Authorization: `Bearer ${started.token}` };
    try {
      // 1) Projekt z gotowym modułem w kodzie dostaje wielopoziomowy zielony status i notatnik
      const rCreate = await fetch(`${started.url}/api/projects`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          title: "Obsługa komendy voice stop",
          descriptionPl: "Parser voice stop i wyciszenie TTS",
          checklistItems: ["Parser voice stop bez echa TTS"],
          targetFiles: ["src/lib/voiceHelper.ts"],
          verifyTestFile: "tests/voiceHelper.test.ts",
          autoEnqueue: false,
        }),
      });
      expect(rCreate.status).toBe(201);
      const created = await rCreate.json();
      const pid = created.project.id;
      const itemId = created.project.checklist[0].id;
      expect(created.project.notebook).toBeTruthy();
      expect(created.project.notebook.whereFiles).toContain("src/lib/voiceHelper.ts");
      expect(["VERIFIED_TEST_GREEN", "LIVE_BUILT_GREEN", "GROWING_GREEN"]).toContain(created.project.statusBadgeTier);
      expect(created.project.checklist[0].status).toBe("VERIFIED_DONE");
      expect(["VERIFIED_TEST_GREEN", "BUILT_IN_CODE_GREEN"]).toContain(created.project.checklist[0].statusBadgeTier);

      // 2) Edycja notatnika projektu i punktu checklisty przez HTTP
      const rNb = await fetch(`${started.url}/api/projects/notebook`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          projectId: pid,
          userNotesPl: "To już działa stabilnie — nie twórz drugiego parsera!",
          doNotRebuildPl: "Chroniony moduł voiceHelper.ts — zakaz budowania 2x.",
        }),
      });
      expect(rNb.status).toBe(200);
      const nbData = await rNb.json();
      expect(nbData.ok).toBe(true);
      expect(nbData.notebook.userNotesPl).toContain("nie twórz drugiego parsera");

      const rItemNb = await fetch(`${started.url}/api/projects/notebook`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          projectId: pid,
          itemId,
          userNotesPl: "Notatka punktu checklisty dla agenta.",
        }),
      });
      expect(rItemNb.status).toBe(200);
      const itemNbData = await rItemNb.json();
      expect(itemNbData.notebook.userNotesPl).toContain("Notatka punktu");

      // 3) Rejestr zbudowanych modułów i brief dla Nadzorcy zawierają notatkę użytkownika
      const rBuilt = await fetch(`${started.url}/api/projects/already-built`, { headers: hdr });
      expect(rBuilt.status).toBe(200);
      const builtData = await rBuilt.json();
      expect(builtData.ok).toBe(true);
      expect(builtData.registry.some((x: { itemId: string }) => x.itemId === itemId)).toBe(true);
      expect(builtData.briefText).toContain("nie twórz drugiego parsera");

      // 4) Strażnik anty-duplikacji blokuje w Nadzorcy próbę zbudowania istniejącego modułu 2x
      const ledger = createProjectsLedger({ repoRoot: repo });
      const dupCheck = ledger.checkDuplicateWork({
        title: "Stworz nowy parser voice stop bez echa TTS",
        prompt: "Zbuduj od nowa parser voice stop",
        targetFiles: ["src/lib/voiceHelper.ts"],
      });
      expect(dupCheck.isDuplicate).toBe(true);
      expect(dupCheck.reasonPl).toContain("NIE buduj go drugi raz");

      // Poprawka błędu / test NIE jest blokowana jako duplikat
      const fixCheck = ledger.checkDuplicateWork({
        title: "Napraw błąd parsera voice stop i dopisz test regresji",
        prompt: "Dodaj asercję brzegową",
        targetFiles: ["src/lib/voiceHelper.ts"],
      });
      expect(fixCheck.isDuplicate).toBe(false);

      const mockPool = {
        invokeForRole: async () => ({
          provider: "mock",
          model: "mock-critic",
          content: JSON.stringify({
            coherenceScore: 90,
            harmonyScore: 92,
            verdictPl: "Test nadzoru anty-duplikacji",
            imperfections: [
              {
                title: "Stworz nowy parser voice stop bez echa TTS",
                prompt: "Zbuduj od nowa parser voice stop",
                targetFiles: ["src/lib/voiceHelper.ts"],
                verifyTestFile: "tests/voiceHelper.test.ts",
              },
            ],
          }),
        }),
      };
      const enqueuedBySupervisor: unknown[] = [];
      const supReport = await runSupervisorReviewCycle({
        repoRoot: repo,
        providerPool: mockPool,
        projectsLedger: ledger,
        enqueueTaskFn: (t: unknown) => {
          enqueuedBySupervisor.push(t);
          return { ok: true, task: { id: "t1", title: "x" } };
        },
      });
      expect(supReport.duplicatesBlocked).toBeGreaterThanOrEqual(1);
      expect(enqueuedBySupervisor.length).toBe(0);

      // 5) Notatnik zadania w kolejce 24/7 (POST /api/nonstop-queue/task-notebook)
      const rEnq = await fetch(`${started.url}/api/nonstop-queue/enqueue`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          title: "Rozszerz testy voice helpera",
          prompt: "Dopisz 1 test brzegowy",
          targetFiles: ["src/lib/voiceHelper.ts"],
          verifyTestFile: "tests/voiceHelper.test.ts",
        }),
      });
      expect(rEnq.status).toBe(201);
      const enqData = await rEnq.json();
      const tid = enqData.task.id;
      expect(enqData.task.notebook).toBeTruthy();
      expect(enqData.task.statusBadgeTier).toBe("PENDING_SLATE");

      const rTaskNb = await fetch(`${started.url}/api/nonstop-queue/task-notebook`, {
        method: "POST",
        headers: hdr,
        body: JSON.stringify({
          taskId: tid,
          userNotesPl: "Zachowaj pełną kompatybilność ES2019.",
          howItWorksPl: "Uruchom vitest na tests/voiceHelper.test.ts.",
        }),
      });
      expect(rTaskNb.status).toBe(200);
      const tnbData = await rTaskNb.json();
      expect(tnbData.ok).toBe(true);
      expect(tnbData.task.notebook.userNotesPl).toContain("ES2019");
    } finally {
      await srv.close();
      fs.rmSync(repo, { recursive: true, force: true });
      fs.rmSync(runtimeDir, { recursive: true, force: true });
    }
  });
});
