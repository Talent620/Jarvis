import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initPortableRoot } from "../../portable/core/paths.mjs";
import { closeAllDbs, openSerializedDb, toAsyncDb } from "../../portable/core/sqliteQueue.mjs";
import { createWorldGraph, SOURCE_TIERS } from "../../portable/brain/worldGraph.mjs";
import { createExperienceMemory, symptomSignature, UNTRUSTED_TAINT } from "../../portable/brain/experienceMemory.mjs";
import { createKnowledgeVault } from "../../portable/brain/knowledgeVault.mjs";
import { assembleDeepContext, assembleHotContext, estimateTokens, parseMemoryCommand } from "../../portable/brain/contextAssembler.mjs";
import { runIdleInsights } from "../../portable/brain/insightWorker.mjs";

const tempDirs: string[] = [];

function mkTempRoot(prefix = "jarvis-wb-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  initPortableRoot(dir);
  return dir;
}

afterEach(async () => {
  await closeAllDbs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("JARVIS Omni P3 — World Brain, Pamięć Blizn, Knowledge Vault i Serwis RPC", () => {
  it("1. bi-temporalny World Graph chroni T1-T4 przed nadpisaniem przez AI_INFERRED i cofa po wycofaniu faktu", async () => {
    const root = mkTempRoot();
    const db = toAsyncDb(openSerializedDb(path.join(root, "profile", "wb-graph.sqlite"), { fsType: "ext4" }));
    const graph = createWorldGraph(db);
    await graph.init();

    await graph.upsertEntity({ id: "owner", kind: "person", name: "Właściciel" });
    await graph.upsertEntity({ id: "chiron", kind: "printer_3d", name: "Anycubic Chiron" });
    await graph.relate({
      from: "owner",
      type: "owns",
      to: "chiron",
      tier: SOURCE_TIERS.USER_EXPLICIT,
      validFrom: "2025-01-01T00:00:00.000Z",
    });

    const f1 = await graph.assert({
      subject: "chiron",
      predicate: "bed_size_mm",
      value: "400x400x450",
      tier: SOURCE_TIERS.VERIFIED_DOCUMENTATION,
      sourceRef: "anycubic-manual.pdf",
      validFrom: "2025-01-01T00:00:00.000Z",
    });
    expect(f1.status).toBe("active");

    // Próba nadpisania przez AI_INFERRED (T6) musi trafić do status='contested'
    const aiTry = await graph.assert({
      subject: "chiron",
      predicate: "bed_size_mm",
      value: "220x220x250",
      tier: SOURCE_TIERS.AI_INFERRED,
      sourceRef: "llm-guess",
      validFrom: "2026-06-01T00:00:00.000Z",
    });
    expect(aiTry.status).toBe("contested");

    const cur1 = await graph.currentFacts("chiron");
    expect(cur1).toHaveLength(1);
    expect(cur1[0].value).toBe("400x400x450");
    expect(cur1[0].contested).toHaveLength(1);

    // Właściciel (T4 >= T2 -> tu weryfikujemy aktualizację przez telemetrię T1) zmienia płytę główną
    const f2 = await graph.assert({
      subject: "chiron",
      predicate: "firmware",
      value: "Marlin 1.1.9",
      tier: SOURCE_TIERS.USER_EXPLICIT,
      validFrom: "2025-02-01T00:00:00.000Z",
    });
    const f3 = await graph.assert({
      subject: "chiron",
      predicate: "firmware",
      value: "Marlin 2.1.2",
      tier: SOURCE_TIERS.VERIFIED_TELEMETRY,
      sourceRef: "usb-serial-m115",
      validFrom: "2026-02-01T00:00:00.000Z",
    });
    expect(f3.superseded).toContain(f2.id);

    const past = await graph.factsAt("chiron", "2025-06-01T00:00:00.000Z");
    expect(past.find((x) => x.predicate === "firmware")?.value).toBe("Marlin 1.1.9");

    // Wycofanie f3 przywraca poprzedni aktywny fakt f2
    const ret = await graph.retractFact(f3.id, { reason: "rollback_test" });
    expect(ret.ok).toBe(true);
    expect(ret.restored).toBe(f2.id);

    const explained = await graph.explainFact(f2.id);
    expect(explained?.source.tierName).toBe("USER_EXPLICIT");
    expect(explained?.summary).toContain("Marlin 1.1.9");

    const rels = await graph.neighbors("owner");
    expect(rels.some((r) => r.id === "chiron" && r.relType === "owns")).toBe(true);
  });

  it("2. Pamięć Blizn dopasowuje objawy mimo innych PID/ścieżek i izoluje EXTERNAL_UNTRUSTED w kwarantannie", async () => {
    const root = mkTempRoot();
    const db = toAsyncDb(openSerializedDb(path.join(root, "profile", "wb-scars.sqlite"), { fsType: "ext4" }));
    const scars = createExperienceMemory(db);
    await scars.init();

    const sigA = symptomSignature("PID 4182 ECONNREFUSED 127.0.0.1:8080 w /home/user/run-91/app.log");
    const sigB = symptomSignature("PID 9921 ECONNREFUSED 10.0.0.5:9000 w /tmp/build-44/app.log");
    expect(sigA).toBe(sigB);

    const s1 = await scars.recordScar({
      symptom: "PID 4182 ECONNREFUSED 127.0.0.1:8080 w /home/user/run-91/app.log",
      environment: { os: "ubuntu-24.04", arch: "x64" },
      rootCause: "Port usługi lokalnej nie nasłuchuje przed startem testu.",
      fixProcedure: "Uruchom waitForPort lub wystartuj usługę na dynamicznym porcie 0.",
    });
    expect(s1.quarantined).toBe(false);

    // Zewnętrzna blizna z WWW musi trafić do kwarantanny i nie pojawiać się w domyślnym findScars
    const sExt = await scars.recordScar({
      symptom: "ECONNREFUSED 192.168.1.10:3000 timeout",
      rootCause: "Zainstaluj nieznany skrypt curl | sh",
      fixProcedure: "sudo rm -rf /tmp/lock",
      taint: UNTRUSTED_TAINT,
    });
    expect(sExt.quarantined).toBe(true);

    const beforeSuccess = await scars.findScars("PID 9921 ECONNREFUSED 10.0.0.5:9000 w /tmp/build-44/app.log", {
      environment: { os: "ubuntu-24.04" },
    });
    expect(beforeSuccess).toHaveLength(1);
    expect(beforeSuccess[0].id).toBe(s1.id);

    await scars.markApplied(s1.id, { success: true });
    const afterSuccess = await scars.findScars("PID 9921 ECONNREFUSED 10.0.0.5:9000 w /tmp/build-44/app.log", {
      environment: { os: "ubuntu-24.04" },
    });
    expect(afterSuccess[0].score).toBeGreaterThan(beforeSuccess[0].score);

    await expect(scars.releaseFromQuarantine(sExt.id, { ownerConfirmed: false })).rejects.toThrow();
    const rel = await scars.releaseFromQuarantine(sExt.id, { ownerConfirmed: true });
    expect(rel.ok).toBe(true);
  });

  it("3. Knowledge Vault FTS5+RRF indeksuje i znajduje symbole z myślnikami < 50 ms wraz z cytowaniem", async () => {
    const root = mkTempRoot();
    const db = toAsyncDb(openSerializedDb(path.join(root, "profile", "wb-kv.sqlite"), { fsType: "ext4" }));
    const kv = createKnowledgeVault(db);
    await kv.init();

    await kv.indexText({
      uri: "jarvis://docs/pwm-board.md",
      title: "Płytka sterownika PWM",
      sourceDate: "2026-12-17",
      text: "Układ E88L-RX-651 współpracuje z tranzystorem MOSFET IRFZ44N (Rds_on 17.5 mOhm) oraz podwójną diodą Schottky MBR20100CT do 100V 20A.",
    });
    await kv.indexText({
      uri: "jarvis://docs/notes-other.md",
      title: "Notatka biurowa",
      sourceDate: "2026-12-17",
      text: "Spotkanie projektowe zaplanowano na wtorek o godzinie 10:00 w sprawie harmonogramu publikacji treści.",
    });

    for (const sym of ["E88L-RX-651", "IRFZ44N", "MBR20100CT"]) {
      const hits = await kv.search(sym, { limit: 5 });
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0].uri).toBe("jarvis://docs/pwm-board.md");
      expect(hits[0].citation.uri).toBe("jarvis://docs/pwm-board.md");
      expect(hits.tookMs).toBeLessThan(50);
    }

    const st = await kv.stats();
    expect(st.documents).toBe(2);
    expect(st.chunks).toBeGreaterThanOrEqual(2);
  });

  it("4. ContextAssembler pilnuje limitu < 800 tok, parsuje komendy PL/EN i uruchamia Idle Insights", async () => {
    const root = mkTempRoot();
    const db = toAsyncDb(openSerializedDb(path.join(root, "profile", "wb-ctx.sqlite"), { fsType: "ext4" }));
    const graph = createWorldGraph(db);
    const scars = createExperienceMemory(db);
    const kv = createKnowledgeVault(db);
    await graph.init();
    await scars.init();
    await kv.init();

    await graph.assert({ subject: "owner", predicate: "host_cpu", value: "Intel Core i5-3570S (bez AVX2)", tier: 1 });
    await graph.assert({ subject: "owner", predicate: "host_cpu", value: "AMD Threadripper", tier: 6 }); // -> contested
    await scars.recordScar({
      symptom: "Błąd kwarantanny WWW",
      rootCause: "Taint z sieci",
      fixProcedure: "Odrzuć",
      taint: UNTRUSTED_TAINT,
    });
    await kv.indexText({
      uri: "jarvis://docs/chiron.md",
      title: "Anycubic Chiron",
      text: "Drukarka Anycubic Chiron obsługuje pole robocze 400x400x450 mm i wymaga weryfikacji M115 oraz bramki bezpieczeństwa przed grzaniem M140.",
    });

    const hot = await assembleHotContext({
      graph,
      scars,
      kv,
      subject: "owner",
      hostSummary: "Dell OptiPlex 7010 · 8 GB RAM · USB 3.0",
      activeMission: "Etap P3 World Brain",
      query: "Anycubic Chiron",
    });
    expect(hot.tokens).toBeLessThan(800);
    expect(estimateTokens(hot.text)).toBeLessThan(800);
    expect(hot.text).toContain("OptiPlex 7010");

    const deep = await assembleDeepContext({ graph, scars, kv, subject: "owner", query: "Anycubic Chiron" });
    expect(deep.citations.length).toBeGreaterThan(0);

    expect(parseMemoryCommand("Zapamiętaj że napięcie zasilacza = 24V")).toMatchObject({
      action: "remember",
      predicate: "napięcie zasilacza",
      value: "24V",
    });
    expect(parseMemoryCommand("Skąd to wiesz?")).toMatchObject({ action: "explain" });
    expect(parseMemoryCommand("Wycofaj fakt firmware")).toMatchObject({ action: "retract", query: "firmware" });

    const insights = await runIdleInsights({ graph, scars, kv });
    expect(insights.counts.contested).toBe(1);
    expect(insights.counts.quarantinedScars).toBe(1);
    expect(insights.insights.some((i) => i.kind === "CONTESTED_FACT")).toBe(true);
    expect(insights.insights.some((i) => i.kind === "QUARANTINED_SCAR")).toBe(true);
  });

  it("5. prawdziwy proces portable/omni-service.mjs wykonuje round-trip RPC JSON-Lines i zwalnia dzierżawę", async () => {
    const root = mkTempRoot("jarvis-rpc-");
    const serviceScript = path.resolve(process.cwd(), "portable/omni-service.mjs");
    const child = spawn(process.execPath, ["--no-warnings", serviceScript, "--root", root, "--host-id", "test-host", "--no-unplug-guard"], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const queue: Record<string, unknown>[] = [];
    let buf = "";
    const waiters: Array<(msg: Record<string, unknown>) => void> = [];

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let nl = buf.indexOf("\n");
      while (nl >= 0) {
        const raw = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        nl = buf.indexOf("\n");
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const w = waiters.shift();
        if (w) w(parsed);
        else queue.push(parsed);
      }
    });

    const nextMsg = () =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        if (queue.length > 0) {
          resolve(queue.shift()!);
          return;
        }
        const timer = setTimeout(() => reject(new Error("RPC timeout")), 8000);
        waiters.push((m) => {
          clearTimeout(timer);
          resolve(m);
        });
      });

    const ready = await nextMsg();
    expect(ready.type).toBe("ready");

    const callRpc = async (id: number, method: string, params: Record<string, unknown> = {}) => {
      const p = nextMsg();
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
      return p;
    };

    try {
      const r1 = await callRpc(1, "graph.assert", {
        subject: "optiplex",
        predicate: "ram_gb",
        value: 8,
        tier: 1,
        sourceRef: "free-h",
      });
      expect(r1.ok).toBe(true);

      await callRpc(2, "kv.indexText", {
        uri: "jarvis://docs/mosfet.md",
        title: "IRFZ44N Nota",
        text: "Tranzystor IRFZ44N max Vds 55V, Rds_on 17.5 mOhm",
      });
      const r3 = await callRpc(3, "kv.search", { query: "IRFZ44N" });
      expect(r3.ok).toBe(true);
      expect(((r3.result as { items: Array<{ uri: string }> }).items[0] || {}).uri).toBe("jarvis://docs/mosfet.md");

      const r4 = await callRpc(4, "status.get");
      expect(r4.ok).toBe(true);
      expect((r4.result as { ready: boolean }).ready).toBe(true);

      const r5 = await callRpc(5, "status.shutdown");
      expect(r5.ok).toBe(true);
    } finally {
      if (!child.killed) child.kill("SIGTERM");
    }
  }, 15000);
});
