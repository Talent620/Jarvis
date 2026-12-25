import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { diagnoseError } from "../src/lib/errorDoctor";
import { compactMessagesToContextWindow, estimateTokensConservative } from "../src/lib/kingContextBudget";
import { createTurnToolIdempotencyGuard, parseRetryAfterMs, runFailoverWithRetryAfter } from "../src/lib/kingBrainRouterBridge";
import { projectKingMemoryViews, safeReadBrowserMemorySnapshot, type KingMemoryEntry } from "../src/lib/kingMemoryBridge";
import {
  buildUnifiedToolCatalog,
  formatGroundedTruthAnswerPl,
  proposeRulesFromRefusals,
  verifyEffectAfterAttempt,
} from "../src/lib/kingToolRegistry";

const require = createRequire(import.meta.url);
const { createKingMemoryVault } = require("../electron/king-memory-vault.cjs");

const tempDirs: string[] = [];

function makeTempDir(prefix: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    try {
      if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
});

describe("KRÓL JARVIS — Zjednoczenie Królestwa (Etapy 2–5)", () => {
  it("Etap 2: Jedna Pamięć Króla (5 warstw, forever/forget, blokada chmury, migracja kopiująca bez kasowania źródeł)", async () => {
    const dir = makeTempDir("king-mem-");
    const dbPath = path.join(dir, "king-memory.sqlite");
    const goalsA = path.join(dir, "goals-a.json");
    const goalsB = path.join(dir, "goals-b.json");
    const forgeMem = path.join(dir, "memory.json");
    const openMd = path.join(dir, "MEMORY.md");

    fs.writeFileSync(goalsA, JSON.stringify([{ title: "Zbuduj raport sprzedaży" }]), "utf8");
    fs.writeFileSync(goalsB, JSON.stringify([{ title: "Zbuduj raport sprzedaży" }, { title: "Sprawdź dysk /mnt/ai_space" }]), "utf8");
    fs.writeFileSync(forgeMem, JSON.stringify({ lessons: [{ id: "L1", fixSummary: "Zawsze używaj lazyWithRetry" }] }), "utf8");
    fs.writeFileSync(openMd, "# Pamięć testowa\n- Lubię zwięzłe podsumowania\n", "utf8");

    const vault = createKingMemoryVault({ dbPath });
    const mig = vault.migrateCopyOnlyFromLegacyStores({
      goalsPathA: goalsA,
      goalsPathB: goalsB,
      forgeMemoryJsonPath: forgeMem,
      openJarvisMemoryMdPath: openMd,
      browserFacts: ["Preferuję tryb ciemny", "Preferuję tryb ciemny"],
    });

    // Źródła nienaruszone (copy-only!) i zdeduplikowane
    expect(fs.existsSync(goalsA)).toBe(true);
    expect(fs.existsSync(openMd)).toBe(true);
    expect(mig.importedCount).toBe(5);
    expect(mig.deduplicatedCount).toBe(2);
    expect(JSON.stringify(mig)).not.toContain("zwięzłe podsumowania");

    // Forever + cloud_safe + neg_knowledge
    vault.rememberForever("Moje sekrety lokalne nigdy nie idą do chmury");
    vault.upsertEntry({ layer: "preferences", topic: "style", content: "Krótkie odpowiedzi", privacyFlag: "cloud_safe" });
    vault.recordNegativeKnowledge({ questionTopic: "pogoda mars", reasonPl: "Brak czujnika na Marsie" });

    const localView = vault.whatDoYouKnowAboutMe({ allowCloudExport: false });
    const cloudView = vault.whatDoYouKnowAboutMe({ allowCloudExport: true });
    expect(localView.entries.some((e: KingMemoryEntry) => e.forever)).toBe(true);
    expect(cloudView.entries.every((e: KingMemoryEntry) => e.privacyFlag === "cloud_safe")).toBe(true);
    expect(cloudView.entries.length).toBe(1);

    const views = projectKingMemoryViews(localView.entries as KingMemoryEntry[]);
    expect(views.asNegativeKnowledge.length).toBe(1);
    expect(views.asBossPreferences.length).toBe(1);
    expect(views.asProcedures.length).toBe(1);

    const forgot = vault.forgetMatching("sekrety lokalne");
    expect(forgot.deletedCount).toBe(1);

    // Stress burst 1000 operacji (0 błędów)
    for (let i = 0; i < 500; i += 1) {
      vault.upsertEntry({ layer: "episodes", topic: "stress", content: `Zdarzenie #${i}`, source: "stress" });
    }
    for (let i = 0; i < 500; i += 1) {
      vault.queryVault(`Zdarzenie ${i}`, { limit: 3 });
    }
    expect(vault.countEntries()).toBeGreaterThanOrEqual(500);
    vault.close();

    // Ochrona przed timeoutem IndexedDB (<150ms fallback)
    const fb = await safeReadBrowserMemorySnapshot(
      () => new Promise<string[]>(() => {}),
      () => ["z-kopii-localstorage"],
      [],
      40,
    );
    expect(fb.source).toBe("fallback_localstorage");
    expect(fb.data).toEqual(["z-kopii-localstorage"]);
  });

  it("Etap 3: budżet kontekstu 4096 (bez rozdzielania par tool_call/tool), LOCALITY_BLOCKED i failover <10% błędów", async () => {
    const bigMsgs = [];
    for (let i = 0; i < 40; i += 1) {
      bigMsgs.push({ role: "user", content: `Długa wiadomość użytkownika #${i} `.repeat(30) });
      bigMsgs.push({ role: "assistant", content: `Odpowiedź asystenta #${i} `.repeat(30) });
    }
    bigMsgs.push({ role: "assistant", content: "wywołuję narzędzie", tool_calls: [{ id: "tc1", name: "crm_scan" }] });
    bigMsgs.push({ role: "tool", tool_call_id: "tc1", content: "wynik skanu" });

    const beforeTokens = bigMsgs.reduce((acc, m) => acc + estimateTokensConservative(m.content), 0);
    expect(beforeTokens).toBeGreaterThan(8000);

    const compacted = compactMessagesToContextWindow({
      system: "Jesteś Jarvisem.",
      messages: bigMsgs,
      maxContextTokens: 4096,
      reserveOutputTokens: 768,
    });
    expect(compacted.compacted).toBe(true);
    expect(compacted.estimatedInputTokens).toBeLessThanOrEqual(4096 - 768);
    // Para tool_call + tool zachowana na końcu
    expect(compacted.messages[compacted.messages.length - 1].role).toBe("tool");
    expect(Array.isArray(compacted.messages[compacted.messages.length - 2].tool_calls)).toBe(true);

    // LOCALITY_BLOCKED po ludzku
    const diag = diagnoseError("LOCALITY_BLOCKED: Ollama nie potwierdziła trybu bez chmury");
    expect(diag.code).toBe("ai_on_device_blocked");
    expect(diag.title).toContain("LOCALITY_BLOCKED");
    expect(diag.solution).toContain("Ollamę");

    // Symulacja 20 prób failover: primary często pada (429 z Retry-After), backup przejmuje -> 0% końcowych błędów (<10%)
    let failures = 0;
    for (let k = 0; k < 20; k += 1) {
      const res = await runFailoverWithRetryAfter([
        {
          id: "gemini",
          run: async () => {
            if (k < 15) {
              const e = new Error("HTTP 429") as Error & { retryAfter?: string };
              e.retryAfter = "12";
              throw e;
            }
            return "ok-gemini";
          },
        },
        { id: "groq", run: async () => "ok-groq" },
      ]);
      if (!res.ok) failures += 1;
      if (k < 15) expect(res.maxRetryAfterMs).toBe(12_000);
    }
    expect(failures / 20).toBeLessThan(0.1);
    expect(parseRetryAfterMs("30")).toBe(30_000);

    // Idempotencja narzędzi (zero podwójnych akcji po failoverze)
    const guard = createTurnToolIdempotencyGuard();
    expect(guard.tryClaim("crm_task", "hash-1")).toBe(true);
    expect(guard.tryClaim("crm_task", "hash-1")).toBe(false);
  });

  it("Etap 4–5: jednolity rejestr narzędzi, uczenie z odmów CRM, prawda ze źródłem, weryfikacja efektu i raport Strażnika", () => {
    const catalog = buildUnifiedToolCatalog(
      ["crm_save_draft", "crm_task", "never_used_demo_tool", "unknown_xyz_tool"],
      [
        { tool: "crm_save_draft", total: 558, ok: 539, error: 0, denied: 19 },
        { tool: "crm_task", total: 325, ok: 285, error: 0, denied: 40 },
      ],
    );
    expect(catalog.find((t) => t.name === "crm_save_draft")?.smartConsentRule).toBe("auto_draft");
    expect(catalog.find((t) => t.name === "never_used_demo_tool")?.reviewSuggested).toBe(true);
    expect(catalog.find((t) => t.name === "unknown_xyz_tool")?.smartConsentRule).toBe("ask_unknown");

    const proposals = proposeRulesFromRefusals([
      { tool: "crm_task", total: 325, ok: 285, error: 0, denied: 40 },
      { tool: "social_plan_post", total: 45, ok: 35, error: 0, denied: 10 },
    ]);
    expect(proposals.length).toBe(2);
    expect(proposals[0].tool).toBe("crm_task");
    expect(proposals[0].requiresOwnerApproval).toBe(true);

    expect(formatGroundedTruthAnswerPl({ claim: "", certainty: "Nie wiem" })).toBe("Nie wiem — brak potwierdzonego źródła.");
    expect(formatGroundedTruthAnswerPl({ claim: "Dysk ma 35 GB", source: "df", verifiedAt: "2026-12-25", certainty: "Pewne" })).toContain("Źródło: df");

    const unv = verifyEffectAfterAttempt({ toolName: "browser_click", attemptedOk: true, effectConfirmed: false });
    expect(unv.status).toBe("UNVERIFIED_EFFECT");

    const repRaw = execFileSync(process.execPath, [path.resolve("scripts/kingdom-guardian-report.mjs"), "--json"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    const rep = JSON.parse(repRaw);
    expect(rep.ok).toBe(true);
    expect(rep.backupScriptOk).toBe(true);
  });
});
