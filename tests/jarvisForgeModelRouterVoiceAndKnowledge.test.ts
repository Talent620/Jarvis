// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import ForgeWorkspace from "../src/components/ForgeWorkspace";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { isClassified, riskOf } from "../src/lib/permissions";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { matchVoiceKnowledge, retrieveKnowledge } from "../src/lib/knowledge";
import { previewForgeModelRouteLocal } from "../src/lib/forgeClient";
// @ts-expect-error ESM module
import { FORGE_MODEL_CATALOG, routeForgeModelByComplexity } from "../forge/model-catalog-router.mjs";
// @ts-expect-error ESM module
import { CLI_HARNESS_SWE_PLAYBOOK, getSwePlaybookForRole } from "../forge/coding-knowledge.mjs";
// @ts-expect-error ESM module
import { buildGuardrailPromptBlock, DEFAULT_GUARDRAILS } from "../forge/guardrail-prompts.mjs";
// @ts-expect-error ESM module
import { createForgeServer } from "../forge/server.mjs";
// @ts-expect-error ESM module
import { createVoiceToolBridge, detectVoiceToolIntent } from "../live-voice/tools.mjs";

const tmpDirs: string[] = [];
let mountedRoot: Root | null = null;
let mountedContainer: HTMLDivElement | null = null;

function makeTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-forge10-test-"));
  tmpDirs.push(dir);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@local"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "README.md"), "# Test repo\n", "utf8");
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
  return dir;
}

afterEach(async () => {
  if (mountedRoot) {
    await act(async () => { mountedRoot?.unmount(); });
    mountedRoot = null;
  }
  if (mountedContainer) {
    mountedContainer.remove();
    mountedContainer = null;
  }
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("JARVIS Forge 10.0 — Katalog modeli, Auto-Router, Playbook SWE, Live Voice i Wiedza", () => {
  it("1. FORGE_MODEL_CATALOG zawiera 11 kompletnych profili modeli i polskie opisy który do czego", () => {
    expect(FORGE_MODEL_CATALOG).toHaveLength(11);
    for (const item of FORGE_MODEL_CATALOG) {
      expect(item.id).toBeTruthy();
      expect(item.title).toBeTruthy();
      expect(item.bestForPl.length).toBeGreaterThan(20);
      expect(item.avoidWhenPl.length).toBeGreaterThan(15);
      expect(item.costBadge).toBeTruthy();
      expect(item.speedLabelPl).toBeTruthy();
    }
  });

  it("2. routeForgeModelByComplexity dobiera optymalny model wg trudności, intencji, 0.00 PLN i prywatności", () => {
    const readyAll = [
      { id: "opencode", status: "ready" },
      { id: "qwen_code", status: "ready" },
      { id: "antigravity", status: "ready" },
      { id: "claude_ultra", status: "ready" },
      { id: "codex", status: "ready" },
    ];

    const quick = routeForgeModelByComplexity({
      goal: "Popraw literówkę w komentarzu",
      harnessesStatus: readyAll,
    });
    expect(quick.difficulty.level).toBe("simple");
    expect(quick.recommended.engine).toBe("opencode");
    expect(quick.recommended.zeroCostStrict).toBe(true);

    const review = routeForgeModelByComplexity({
      goal: "Zrób code review ostatnich zmian git diff",
      harnessesStatus: readyAll,
    });
    expect(review.intent.id).toBe("code_review");
    expect(review.recommended.engine).toBe("codex");
    expect(review.recommended.mode).toBe("review");

    const security = routeForgeModelByComplexity({
      goal: "Przeprowadź audyt bezpieczeństwa mostu IPC i OAuth pod kątem wycieków sekretów",
      harnessesStatus: readyAll,
    });
    expect(security.intent.id).toBe("security_audit");
    expect(security.recommended.engine).toBe("claude_ultra");
    expect(security.recommended.agyModel).toBe("claude-opus-5-5-high");

    const ui = routeForgeModelByComplexity({
      goal: "Popraw wygląd komponentu CSS i układ zakładek panelu",
      harnessesStatus: readyAll,
    });
    expect(ui.intent.id).toBe("ui_ux");
    expect(ui.recommended.engine).toBe("antigravity");

    const algo = routeForgeModelByComplexity({
      goal: "Zoptymalizuj algorytm routingu i wydajność parsera",
      harnessesStatus: readyAll,
    });
    expect(algo.recommended.agyModel).toBe("gemini-4-hydrogen-high");

    const freeOnly = routeForgeModelByComplexity({
      goal: "Zbuduj nową architekturę wielomodułowego podsystemu kolejkowania z testami",
      preferZeroCost: true,
      harnessesStatus: readyAll,
    });
    expect(freeOnly.recommended.zeroCostStrict).toBe(true);
    expect(freeOnly.recommended.engine).toBe("forge_free_mesh");
    expect(freeOnly.daemonRecommendedEngine).toBe("opencode");

    const privateRepo = routeForgeModelByComplexity({
      goal: "Zrefaktoruj tajny moduł klienta",
      repoPrivacyPolicy: "private_client_repo",
      harnessesStatus: readyAll,
    });
    expect(privateRepo.recommended.engine).toBe("forge_free_mesh");
    expect(privateRepo.recommended.costPolicy).toBe("local_only");

    // Lokalny podgląd UI zgodny z backendem
    const preview = previewForgeModelRouteLocal("Przeprowadź audyt bezpieczeństwa OAuth", false);
    expect(preview.recommended.agyModel).toBe("claude-opus-5-5-high");
  });

  it("3. Playbook SWE-bench 2026 jest wstrzykiwany dla każdej roli i do promptów ochronnych CLI", () => {
    expect(getSwePlaybookForRole("architect")).toContain("przyczyny źródłowej");
    expect(getSwePlaybookForRole("developer", { compact: true })).toContain("callers");
    expect(getSwePlaybookForRole("developer", { isPivotOrDebug: true })).toContain("Po 2 nieudanych próbach");
    expect(getSwePlaybookForRole("reviewer")).toContain("ES2019");
    const guardBlock = buildGuardrailPromptBlock({ rules: DEFAULT_GUARDRAILS, customPromptText: "" });
    expect(guardBlock).toContain("[PLAYBOOK AUTONOMICZNEJ INŻYNIERII SWE 2026]");
    expect(guardBlock).toContain(CLI_HARNESS_SWE_PLAYBOOK);
  });

  it("4. Serwer Forge udostępnia /api/models/catalog, /api/models/route i auto-routing w /api/daemon/enqueue", async () => {
    const repoRoot = makeTempGitRepo();
    const srv = createForgeServer({
      port: 0,
      defaultRepoRoot: repoRoot,
      daemonHarnessRunner: async () => ({ ok: true, exitCode: 0, durationMs: 12, stdout: "OK test mock" }),
    });
    const started = await srv.start();
    try {
      const sessRes = await fetch(`${started.url}/api/session`, { headers: { "X-Forge-Client": "cli" } });
      const sess = await sessRes.json();
      expect(sess.ok).toBe(true);

      const catRes = await fetch(`${started.url}/api/models/catalog`, {
        headers: { "X-Forge-Client": "cli", "X-Forge-Token": sess.token },
      });
      const catJson = await catRes.json();
      expect(catRes.status).toBe(200);
      expect(catJson.ok).toBe(true);
      expect(catJson.catalog).toHaveLength(11);

      const routeRes = await fetch(`${started.url}/api/models/route`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forge-Client": "cli", "X-Forge-Token": sess.token },
        body: JSON.stringify({ goal: "Popraw literówkę w komentarzu" }),
      });
      const routeJson = await routeRes.json();
      expect(routeRes.status).toBe(200);
      expect(routeJson.ok).toBe(true);
      expect(routeJson.recommended.zeroCostStrict).toBe(true);

      const enqRes = await fetch(`${started.url}/api/daemon/enqueue`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forge-Client": "cli", "X-Forge-Token": sess.token },
        body: JSON.stringify({ goal: "Popraw literówkę w komentarzu", engine: "auto", repoPath: repoRoot }),
      });
      const enqJson = await enqRes.json();
      expect(enqRes.status).toBe(202);
      expect(enqJson.ok).toBe(true);
      expect(enqJson.routed).toBeTruthy();
      expect(enqJson.job.routedReason.length).toBeGreaterThan(10);

      // Test mostu głosowego live-voice/tools.mjs (:3230 -> :3220)
      const bridge = createVoiceToolBridge({
        repoRoot,
        memoryStore: { addMemory: () => null, retrieveContext: async () => [] },
        forgeUrl: started.url,
      });
      const advRes = await bridge.executeSafeTool("forge_model_advisor", { goal: "jaki model w Forge do audytu IPC" });
      expect(advRes.ok).toBe(true);
      expect(advRes.summary).toContain("polecam");

      const dispRes = await bridge.executeSafeTool("forge_dispatch", { goal: "Popraw drobny komentarz w pliku README" });
      expect(dispRes.ok).toBe(true);
      expect(dispRes.summary).toContain("Auto-Router dobrał");

      const diagRes = await bridge.executeSafeTool("forge_diagnose", { goal: "status forge" });
      expect(diagRes.ok).toBe(true);
      expect(diagRes.summary).toContain("Kolejka w tle");
    } finally {
      await srv.close();
    }
  }, 15_000);

  it("5. Live Voice niezmienniki, lokalne komendy Forge 10.0 i detectVoiceToolIntent", () => {
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
    expect(LIVE_VOICE_CORE_TOOLS.has("forge_mission_control")).toBe(false);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("forge_mission_control")).toBe(true);
    expect(isClassified("forge_mission_control")).toBe(true);
    expect(riskOf("forge_mission_control")).toBe("write");

    expect(parseLocalToolCommand("otwórz osobne okno Forge")).toEqual({
      name: "forge_mission_control",
      input: { action: "open_window" },
    });
    expect(parseLocalToolCommand("status forge")).toEqual({
      name: "forge_mission_control",
      input: { action: "status" },
    });
    expect(parseLocalToolCommand("katalog modeli forge")).toEqual({
      name: "forge_mission_control",
      input: { action: "catalog" },
    });
    expect(parseLocalToolCommand("jaki model w Forge do audytu IPC")).toEqual({
      name: "forge_mission_control",
      input: { action: "route_explain", goal: "audytu ipc" },
    });
    expect(parseLocalToolCommand("zleć w Forge: popraw walidację pola")).toEqual({
      name: "forge_mission_control",
      input: { action: "enqueue_auto", goal: "popraw walidację pola" },
    });

    expect(detectVoiceToolIntent("zleć w Forge: napraw błąd w module")?.tool).toBe("forge_dispatch");
    expect(detectVoiceToolIntent("jaki model w Forge do architektury?")?.tool).toBe("forge_model_advisor");
    const applyIntent = detectVoiceToolIntent("zastosuj zmiany z Forge");
    expect(applyIntent?.tool).toBe("forge_apply_latest");
    expect(applyIntent?.requiresConfirmation).toBe(true);
    expect(detectVoiceToolIntent("status forge")?.tool).toBe("forge_diagnose");
  });

  it("6. Wiedza konwersacyjna i głosowa JARVIS-a zna modele Forge i zasady SWE", () => {
    const forgeHit = retrieveKnowledge("który model w forge claude opus sonnet qwen");
    expect(forgeHit).toContain("Forge");
    expect(forgeHit.length).toBeGreaterThan(80);

    const voiceHit = matchVoiceKnowledge("jaki model w forge do architektury i bezpieczenstwa", 480);
    expect(voiceHit.length).toBeGreaterThan(30);
    expect(voiceHit.length).toBeLessThanOrEqual(480);

    const sweHit = retrieveKnowledge("regula anty-petli debug nieudane proby swe bench");
    expect(sweHit).toContain("Anty-Pętli");
  });

  it("7. ForgeWorkspace renderuje Auto-Router Złożoności i przewodnik modeli „Który do czego?”", async () => {
    mountedContainer = document.createElement("div");
    document.body.appendChild(mountedContainer);
    mountedRoot = createRoot(mountedContainer);

    await act(async () => {
      mountedRoot?.render(createElement(ForgeWorkspace, { standalone: true }));
    });

    const byTestId = (id: string) => mountedContainer?.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    expect(byTestId("forge-auto-router-bar")).toBeTruthy();
    expect(byTestId("forge-route-recommendation")).toBeTruthy();

    const textarea = mountedContainer.querySelector("#forge-goal-input") as HTMLTextAreaElement | null;
    expect(textarea).toBeTruthy();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    await act(async () => {
      nativeSetter?.call(textarea, "Zrób code review ostatnich zmian git diff");
      textarea?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(byTestId("forge-route-recommendation")?.textContent).toContain("Codex");

    await act(async () => {
      byTestId("forge-toggle-model-guide-btn")?.click();
    });
    const guide = byTestId("forge-model-guide-panel");
    expect(guide?.textContent).toContain("Qwen4 35B");
    expect(guide?.textContent).toContain("Claude Opus 5.5");

    await act(async () => {
      byTestId("forge-pick-model-qwen4_35b_opencode")?.click();
    });
    expect(byTestId("forge-auto-router-bar")?.textContent).toContain("Tryb ręcznego wyboru");
  });
});
