import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  getDailyImproverStatus,
  isProviderAllowedForZeroCost,
  parseNvidiaKeyPool,
  remapRetiredModel,
  runDailyFreeImprovementCycle,
} from "../forge/daily-free-improver.mjs";
import { parseVoiceAutonomyGrant, parseVoiceConsent, parseStrictActionVoiceConsent } from "../src/lib/voiceConsent";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { detectVoiceToolIntent } from "../live-voice/tools.mjs";
import { routeVoiceIntent } from "../live-voice/router.mjs";
import { parseNvidiaKeyPool as parseLiveNvidiaKeyPool } from "../live-voice/llm.mjs";
import { classifyLiveVoiceConfirmation, parseLiveAutonomyCommand } from "../live-voice/server.mjs";

const K1 = "nvapi-" + "a".repeat(64);
const K2 = "nvapi-" + "b".repeat(64);
const CONCAT_BAD = K1 + K2; // 140 chars — powinien zostać odrzucony

describe("JARVIS 7.0 — Daily Free-Quota Engine + Voice Autonomy + Polish Comprehension", () => {
  it("parseNvidiaKeyPool rozdziela dwa niezależne klucze, deduplikuje i odrzuca sklejony ciąg", () => {
    const pool = parseNvidiaKeyPool({
      NVIDIA_API_KEYS: `${K1}, ${K2}; ${CONCAT_BAD}`,
      NVIDIA_API_KEY: K1,
    });
    expect(pool).toEqual([K1, K2]);
    expect(parseLiveNvidiaKeyPool({ NVIDIA_API_KEYS: `${K1},${K2}`, NVIDIA_API_KEY: CONCAT_BAD })).toEqual([K1, K2]);
  });

  it("wymusza politykę zero_cost — blokuje Colab, Modal, OpenAI, Anthropic, xAI i płatne OpenRouter", () => {
    expect(isProviderAllowedForZeroCost("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")).toBe(true);
    expect(isProviderAllowedForZeroCost("cohere", "command-a-03-2025")).toBe(true);
    expect(isProviderAllowedForZeroCost("openrouter", "deepseek/deepseek-chat-v3-0324:free")).toBe(true);
    expect(isProviderAllowedForZeroCost("openrouter", "openai/gpt-5")).toBe(false);
    expect(isProviderAllowedForZeroCost("colab", "any")).toBe(false);
    expect(isProviderAllowedForZeroCost("modal", "any")).toBe(false);
    expect(isProviderAllowedForZeroCost("openai", "gpt-5")).toBe(false);
    expect(isProviderAllowedForZeroCost("anthropic", "claude-opus")).toBe(false);
    expect(isProviderAllowedForZeroCost("xai", "grok-4")).toBe(false);
  });

  it("remapuje wycofane modele HTTP 410 na aktywne darmowe modele NVIDIA NIM", () => {
    expect(remapRetiredModel("qwen/qwen3.5-397b-a17b")).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(remapRetiredModel("meta/llama-3.3-70b-instruct")).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(remapRetiredModel("nvidia/nemotron-3-ultra-550b-a55b")).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
  });

  it("runDailyFreeImprovementCycle uruchamia 3 rundy, redaguje sekrety i kwarantannuje HTTP 402", async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-dfi-test-"));
    try {
      fs.mkdirSync(path.join(tmpRepo, "live-voice"), { recursive: true });
      fs.writeFileSync(path.join(tmpRepo, "live-voice/tools.mjs"), "// test tools file", "utf8");

      let callNum = 0;
      const mockFetch = vi.fn(async (_url) => {
        callNum += 1;
        if (callNum === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{
                message: {
                  content: JSON.stringify({
                    gaps: [{ title: "Literówka STT", targetFile: "live-voice/tools.mjs", problem: `Test secret ${K1}`, priority: "high" }],
                  }),
                },
              }],
            }),
          };
        }
        if (callNum === 2) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{
                message: {
                  content: JSON.stringify({
                    improvements: [{
                      title: "Obsługa espe32",
                      targetFile: "live-voice/router.mjs",
                      problem: "STT myli esp32 z espe32",
                      solution: "Dodać alias espe32",
                      priority: "high",
                      risk: "low",
                    }],
                    hardVoiceTestCases: [{ phrase: "nie, nie potwierdzam", expectedCategory: "confirm_no", note: "podwójne przeczenie" }],
                  }),
                },
              }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  reviews: [{ title: "Obsługa espe32", approved: true, reason: "Bezpieczne ES2019" }],
                }),
              },
            }],
          }),
        };
      });

      const fakeDaemon = { enqueueJob: vi.fn(() => ({ ok: true, job: { id: "job_test_01" } })) };
      const res = await runDailyFreeImprovementCycle({
        repoRoot: tmpRepo,
        focus: "voice_comprehension_pl",
        daemon: fakeDaemon,
        autoQueueWorktree: true,
        envObj: { NVIDIA_API_KEYS: `${K1},${K2}`, COHERE_API_KEY: "cohere_test_key_placeholder" },
        fetchImpl: mockFetch,
        quiet: true,
      });

      expect(res.ok).toBe(true);
      expect(res.run?.callsMade).toBe(3);
      expect(res.run?.estimatedCostPln).toBe(0);
      expect(res.run?.queuedJobId).toBe("job_test_01");
      expect(fakeDaemon.enqueueJob).toHaveBeenCalledTimes(1);

      const savedRaw = fs.readFileSync(path.join(tmpRepo, ".jarvis-forge", "daily-free-improver.json"), "utf8");
      expect(savedRaw).not.toContain(K1);
      expect(savedRaw).not.toContain(K2);

      const status = getDailyImproverStatus({ repoRoot: tmpRepo, envObj: { NVIDIA_API_KEYS: `${K1},${K2}` } });
      expect(status.todayQuota.totalCalls).toBe(3);
      expect(status.providers.find((p) => p.id === "cerebras")?.status).toBe("BILLING_QUARANTINE");
    } finally {
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });

  it("voiceConsent obsługuje naturalne polskie potwierdzenia, konflikty i głosowe uprawnienia", () => {
    expect(parseVoiceConsent("dawaj")).toBe("unclear");
    expect(parseVoiceConsent("działaj")).toBe("yes");
    expect(parseVoiceConsent("wdróż")).toBe("yes");
    expect(parseVoiceConsent("pozwalam")).toBe("yes");
    expect(parseVoiceConsent("odwołaj")).toBe("no");
    expect(parseVoiceConsent("nie potwierdzam")).toBe("unclear");
    expect(parseVoiceConsent("tak, jednak nie")).toBe("unclear");

    expect(parseStrictActionVoiceConsent("pozwalam na wysyłkę maila", { confidence: 0.92 }).decision).toBe("yes");
    expect(parseStrictActionVoiceConsent("dawaj", { confidence: 0.95 }).decision).toBe("unclear");
    expect(parseStrictActionVoiceConsent("nie, nie potwierdzam publikacji", { confidence: 0.95 }).decision).toBe("unclear");

    expect(parseVoiceAutonomyGrant("Jarvis, daj pełne uprawnienia na tę sesję").action).toBe("grant_session");
    expect(parseVoiceAutonomyGrant("włącz pełną autonomię").action).toBe("grant_session");
    expect(parseVoiceAutonomyGrant("tryb bezpieczny").action).toBe("revoke_session");
    expect(parseVoiceAutonomyGrant("jakie masz uprawnienia").action).toBe("status");
    expect(parseVoiceAutonomyGrant("jaka jest pogoda").action).toBe("none");
  });

  it("live-voice/server.mjs bezpiecznie klasyfikuje sprzeczne potwierdzenia i komendy autonomii", () => {
    expect(classifyLiveVoiceConfirmation("nie, nie potwierdzam")).toBe("no");
    expect(classifyLiveVoiceConfirmation("tak, ale anuluj")).toBe("unclear");
    expect(classifyLiveVoiceConfirmation("dawaj")).toBe("none");
    expect(classifyLiveVoiceConfirmation("pozwalam")).toBe("yes");
    expect(classifyLiveVoiceConfirmation("tak, dawaj")).toBe("yes");
    expect(parseLiveAutonomyCommand("daj pełne uprawnienia na tę sesję")).toBe("grant_session");
    expect(parseLiveAutonomyCommand("tryb bezpieczny")).toBe("revoke_session");
  });

  it("live-voice/tools.mjs i router.mjs rozpoznają diagnostykę, darmowe ulepszenia, okna i błędy STT", () => {
    expect(detectVoiceToolIntent("zdiagnozuj problem w systemie")?.tool).toBe("live_problem_solve");
    expect(detectVoiceToolIntent("co nie działa")?.tool).toBe("live_problem_solve");
    expect(detectVoiceToolIntent("uruchom darmowe ulepszenia")?.tool).toBe("daily_free_improver_run");
    expect(detectVoiceToolIntent("status darmowych limitów")?.tool).toBe("daily_free_improver_status");
    const win = detectVoiceToolIntent("otwórz zadania w osobnym oknie");
    expect(win?.tool).toBe("open_module_window");
    expect(win?.args.moduleId).toBe("tasks");

    expect(routeVoiceIntent("czemu to nie działa").mode).toBe("DEEP");
    expect(routeVoiceIntent("sprawdź espe32 na i2c").mode).toBe("SMART");
    expect(routeVoiceIntent("status darmowe limity").mode).toBe("SMART");
  });

  it("localToolCommands.ts rozpoznaje nowe polskie polecenia 0 ms (okna, darmowe limity, autonomia, diagnostyka)", () => {
    expect(parseLocalToolCommand("otwórz zadania w osobnym oknie")).toEqual({
      name: "ui_command",
      input: { type: "open_module_window", moduleId: "tasks", label: "zadania" },
    });
    expect(parseLocalToolCommand("menedżer okien")).toEqual({
      name: "ui_command",
      input: { type: "window_manager" },
    });
    expect(parseLocalToolCommand("uruchom darmowe ulepszenia")).toEqual({
      name: "ui_command",
      input: { type: "daily_free_improver", action: "run" },
    });
    expect(parseLocalToolCommand("status darmowych limitów")).toEqual({
      name: "ui_command",
      input: { type: "daily_free_improver", action: "status" },
    });
    expect(parseLocalToolCommand("włącz pełną autonomię")).toEqual({
      name: "owner_autonomy_control",
      input: { action: "unlock_all" },
    });
    expect(parseLocalToolCommand("daj pełne uprawnienia na sesję")).toEqual({
      name: "ui_command",
      input: { type: "voice_autonomy", unrestricted: true },
    });
    expect(parseLocalToolCommand("tryb bezpieczny")).toEqual({
      name: "ui_command",
      input: { type: "voice_autonomy", unrestricted: false },
    });
    expect(parseLocalToolCommand("zdiagnozuj problem")).toEqual({
      name: "ui_command",
      input: { type: "live_problem_solve" },
    });
  });

  it("zestaw trudnych polskich wypowiedzi z darmowych modeli nie powoduje błędnej klasyfikacji na destrukcyjne akcje", () => {
    // Przykłady wygenerowane przez Cohere + NVIDIA NIM w cyklu live dfi_20261221_f45114
    const negPhrases = [
      "Nie, nie potwierdzam, przerywam!",
      "Nie wiem, może… nie potwierdzam?",
      "Nie potwierdzam, chyba że muszę.",
      "Nie potwierdzam, ale sprawdź git status.",
    ];
    for (const p of negPhrases) {
      expect(parseStrictActionVoiceConsent(p, { confidence: 0.9 }).decision).not.toBe("yes");
    }
    const gitHit = detectVoiceToolIntent("Co tam z git statusem? Pokaż zmiany.");
    expect(gitHit?.requiresConfirmation).not.toBe(true);
    const memHit = detectVoiceToolIntent("Nie, nie potwierdzam, ale sprawdź pamięć.");
    expect(memHit?.requiresConfirmation).not.toBe(true);
  });
});
