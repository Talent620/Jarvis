import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applySearchReplaceBlocks,
  classifyPrivacyTier,
  createBucketForProvider,
  evaluateHarvesterBudget,
  parseSearchReplaceBlocks,
  routeAfterRateLimit,
  routeRequest,
} from "../../src/lib/omni/freeApiNetwork";
import { initPortableRoot } from "../../portable/core/paths.mjs";
import { closeAllDbs, openSerializedDb, toAsyncDb } from "../../portable/core/sqliteQueue.mjs";
import { createQuotaLedger } from "../../portable/brain/quotaLedger.mjs";

const tmpDirs: string[] = [];

function mkTmp(prefix = "jarvis-faza1-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  initPortableRoot(dir);
  return dir;
}

afterEach(async () => {
  await closeAllDbs();
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("FAZA 1 — Zero-Cost Router, SEARCH/REPLACE, QuotaLedger i IdleQuotaHarvester", () => {
  it("1. obsługuje kaskadę 429 oraz 413 i blokuje modele poniżej max_context_tokens", () => {
    const now = 1_750_000_000_000;
    const buckets = {
      groq: createBucketForProvider("groq", now),
      openrouter: createBucketForProvider("openrouter", now),
      gemini: createBucketForProvider("gemini", now),
    };

    // Żądanie 250 tys. tokenów przekracza okno Groq/OpenRouter (131072) i trafia od razu do Gemini (1048576)
    const bigCtx = routeRequest({
      profile: "CODING",
      dataClass: "PUBLIC",
      available: ["groq", "openrouter", "gemini"],
      buckets,
      estimatedTokens: 250000,
      now,
    });
    expect(bigCtx.provider).toBe("gemini");
    expect(bigCtx.skipped.some((s) => s.why === "MAX_CONTEXT_TOKENS_EXCEEDED")).toBe(true);

    // Kaskada 413 na groq przełącza na kolejnego dostawcę w profilu CODING
    const after413 = routeAfterRateLimit(
      {
        profile: "CODING",
        dataClass: "PUBLIC",
        available: ["groq", "openrouter", "gemini"],
        buckets,
        now,
      },
      "groq",
      { "retry-after": "15" },
      413,
    );
    expect(after413.provider).not.toBe("groq");
    expect(["openrouter", "gemini"]).toContain(after413.provider);
  });

  it("2. egzekwuje privacyTier (LOCAL_ONLY -> wyłącznie Ollama, ZERO_RETENTION_API -> bez dostawców trenujących)", () => {
    expect(classifyPrivacyTier("tajne ustawienia", { filePath: ".env.local" })).toBe("LOCAL_ONLY");
    expect(classifyPrivacyTier("moduł płatności", { isPrivateCode: true })).toBe("ZERO_RETENTION_API");

    const localOnly = routeRequest({
      profile: "CODING",
      dataClass: "INTERNAL",
      privacyTier: "LOCAL_ONLY",
      available: ["groq", "gemini", "ollama"],
    });
    expect(localOnly.provider).toBe("ollama");

    const zeroRet = routeRequest({
      profile: "CODING",
      dataClass: "PUBLIC",
      privacyTier: "ZERO_RETENTION_API",
      available: ["gemini", "openrouter", "groq"],
    });
    expect(zeroRet.provider).toBe("groq");
  });

  it("3. parser SEARCH / REPLACE aplikuje jednoznaczne zmiany i odrzuca brak/duplikaty dopasowań", () => {
    const src = [
      "export function calc(x: number) {",
      "  const step = x + 1;",
      "  return step * 2;",
      "}",
    ].join("\n");

    const patch = [
      "<<<<<<< SEARCH",
      "  const step = x + 1;",
      "  return step * 2;",
      "=======",
      "  const step = x + 2;",
      "  return step * 3;",
      ">>>>>>> REPLACE",
    ].join("\n");

    const blocks = parseSearchReplaceBlocks(patch);
    expect(blocks).toHaveLength(1);
    const applied = applySearchReplaceBlocks(src, blocks);
    expect(applied.ok).toBe(true);
    expect(applied.content).toContain("const step = x + 2;");

    const miss = applySearchReplaceBlocks(src, [{ search: "nieistniejacy_blok", replace: "x" }]);
    expect(miss.ok).toBe(false);
    expect(miss.code).toBe("SEARCH_BLOCK_NOT_FOUND");

    const dupSrc = "let a = 1;\nlet a = 1;\n";
    const amb = applySearchReplaceBlocks(dupSrc, [{ search: "let a = 1;", replace: "let a = 2;" }]);
    expect(amb.ok).toBe(false);
    expect(amb.code).toBe("AMBIGUOUS_SEARCH_BLOCK");
  });

  it("4. IdleQuotaHarvester pilnuje rezerwy >= 35% budżetu właściciela i blokuje płatne API", () => {
    const ok = evaluateHarvesterBudget({
      providerId: "groq",
      rpmLimit: 10,
      rpmUsed: 2,
      rpdLimit: 100,
      rpdUsed: 20,
      tpmLimit: 10000,
      tpmEstimated: 1000,
      tokensNeeded: 500,
      idleMs: 45000,
      freeRamMb: 2400,
    });
    expect(ok.allowed).toBe(true);

    // Próba wejścia w strefę poniżej 35% (np. rpdUsed = 70 / 100) musi być odrzucona
    const blocked35 = evaluateHarvesterBudget({
      providerId: "groq",
      rpmLimit: 10,
      rpmUsed: 2,
      rpdLimit: 100,
      rpdUsed: 70,
      idleMs: 45000,
      freeRamMb: 2400,
    });
    expect(blocked35.allowed).toBe(false);
    expect(blocked35.reason).toBe("RESERVE_35_PCT_PROTECTED");

    const paidBlocked = evaluateHarvesterBudget({
      providerId: "anthropic",
      rpmLimit: 100,
      rpmUsed: 0,
      rpdLimit: 1000,
      rpdUsed: 0,
      idleMs: 90000,
      freeRamMb: 4000,
    });
    expect(paidBlocked.allowed).toBe(false);
    expect(paidBlocked.reason).toBe("HARVESTER_ONLY_FREE_PROVIDERS");
  });

  it("5. SQLite free_quota_ledger rejestruje cooldown z nagłówków 429, blokuje płatne i obsługuje probeFreeProviders", async () => {
    const root = mkTmp();
    const db = toAsyncDb(openSerializedDb(path.join(root, "profile", "ledger.sqlite"), { fsType: "ext4" }));
    const ledger = createQuotaLedger(db);
    await ledger.init();

    await expect(
      ledger.recordCallOutcome({ providerId: "anthropic", modelId: "claude-opus-4-8", costClass: "paid" }),
    ).rejects.toThrow(/PAID_API_FORBIDDEN|0_PLN/i);

    const now = 1_750_000_000_000;
    const rec429 = await ledger.recordCallOutcome({
      providerId: "groq",
      modelId: "openai/gpt-oss-120b",
      statusCode: 429,
      headers: { "retry-after": "30" },
      latencyMs: 145,
      now,
    });
    expect(rec429.status).toBe("COOLDOWN");
    expect(Number(rec429.cooldown_until)).toBe(now + 30000);

    const canDuringCd = await ledger.canHarvesterConsume("groq", "openai/gpt-oss-120b", { now: now + 5000 });
    expect(canDuringCd.allowed).toBe(false);
    expect(canDuringCd.reason).toBe("IN_COOLDOWN");

    const probe = await ledger.probeFreeProviders({
      envValues: { GEMINI_API_KEY: "AIza" + "MockKey1234567890", GROQ_API_KEY: "" },
      fetchImpl: (async (url: string) => {
        if (url.includes("generativelanguage")) {
          return new Response(JSON.stringify({ models: [{ name: "gemini-2.5-flash" }] }), { status: 200 });
        }
        if (url.includes("11434")) {
          return new Response(JSON.stringify({ models: [] }), { status: 200 });
        }
        return new Response("{}", { status: 401 });
      }) as typeof fetch,
    });

    const gem = probe.results.find((r: { providerId: string }) => r.providerId === "gemini");
    const groq = probe.results.find((r: { providerId: string }) => r.providerId === "groq");
    expect(gem?.status).toBe("ACTIVE_VERIFIED");
    expect(groq?.status).toBe("NEEDS_AUTHORIZATION");
  });
});
