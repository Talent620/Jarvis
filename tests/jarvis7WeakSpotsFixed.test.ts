import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import {
  extractWakeCommand,
  getDesktopWakeState,
  resetDesktopWakeForTests,
  startDesktopWakeWord,
} from "../src/lib/desktopWakeWord";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { riskOf } from "../src/lib/permissions";
import { buildMigrationPack } from "../scripts/migrate-to-new-pc.mjs";

const require = createRequire(import.meta.url);
const { classifyHardwareTier, detectHardwareTier } = require("../electron/hardware-tier.cjs");
const { createTelegramBridge, splitTelegramText } = require("../electron/telegram-bridge.cjs");

const ROOT = path.resolve(__dirname, "..");
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-weak-test-"));
  tempDirs.push(dir);
  return dir;
}

function readRel(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    if (d) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  }
});

describe("JARVIS 7.0 — Naprawa słabych punktów (Telegram, Wake-Word, Nowy PC, Live Mic)", () => {
  beforeEach(() => {
    resetDesktopWakeForTests();
  });

  it("1. Hardware Tier poprawnie klasyfikuje wszystkie 4 poziomy (od Eco Legacy do Sovereign Beast)", () => {
    const eco = classifyHardwareTier({ ramGb: 3.7, cores: 4, hasAvx2: false, hasDedicatedGpu: false, isUsbRoot: true, isNvme: false });
    expect(eco.tier).toBe("ECO_LEGACY");
    expect(eco.ftsMaxFiles).toBe(600);
    expect(eco.ollamaRecommended).toBe(false);
    expect(eco.disableGpuFlags).toBe(true);

    const std = classifyHardwareTier({ ramGb: 12, cores: 6, hasAvx2: true, hasDedicatedGpu: false, isUsbRoot: false, isNvme: false });
    expect(std.tier).toBe("STANDARD_PC");
    expect(std.ftsMaxFiles).toBe(1500);
    expect(std.recommendedLocalModel).toBe("qwen2.5:7b");

    const pro = classifyHardwareTier({ ramGb: 24, cores: 12, hasAvx2: true, hasDedicatedGpu: false, isUsbRoot: false, isNvme: true });
    expect(pro.tier).toBe("WORKSTATION_PRO");
    expect(pro.ftsMaxFiles).toBe(3000);
    expect(pro.recommendedLocalModel).toBe("qwen2.5:14b");

    const beast = classifyHardwareTier({ ramGb: 64, cores: 24, hasAvx2: true, hasDedicatedGpu: true, isUsbRoot: false, isNvme: true });
    expect(beast.tier).toBe("SOVEREIGN_BEAST");
    expect(beast.qualityTier).toBe("ULTRA");
    expect(beast.ftsMaxFiles).toBe(6000);
    expect(beast.recommendedLocalModel).toBe("qwen2.5:32b");
    expect(beast.disableGpuFlags).toBe(false);

    const real = detectHardwareTier(true);
    expect(["ECO_LEGACY", "STANDARD_PC", "WORKSTATION_PRO", "SOVEREIGN_BEAST"]).toContain(real.tier);
  });

  it("2. Telegram Bridge odrzuca obcy chat_id (Fail-Closed) i nie ujawnia surowego tokenu w status()", async () => {
    const dir = makeTempDir();
    const sent: Array<{ method: string; body: Record<string, unknown> }> = [];
    const incoming: unknown[] = [];
    const tg = createTelegramBridge({
      configPath: path.join(dir, "tg.json"),
      fetchImpl: async (url: string, init?: { body?: string }) => {
        const method = url.split("/").pop() || "";
        sent.push({ method, body: JSON.parse(String(init?.body || "{}")) });
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
      onIncomingCommand: (p: unknown) => incoming.push(p),
    });
    const fakeTok = "FAKE_BOT_DEMO_0000_TEST_TOKEN_9876";
    const st = tg.configure({ token: fakeTok, enabled: false });
    expect(st.configured).toBe(true);
    expect(JSON.stringify(st)).not.toContain(fakeTok);
    expect(st.maskedBotHint).toContain("…");

    const unauth = await tg.handleIncomingUpdate({ message: { chat: { id: 999999 }, text: "/status" } });
    expect(unauth.ok).toBe(false);
    expect(unauth.action).toBe("unauthorized");
    expect(incoming).toHaveLength(0);
    expect(tg.status().rejectedCount).toBe(1);
  });

  it("3. Telegram Bridge paruje właściciela 6-cyfrowym kodem /pair i obsługuje /status + /szukaj + /rada", async () => {
    const dir = makeTempDir();
    const sentTexts: string[] = [];
    const dispatched: Array<{ type: string; topic?: string; text?: string }> = [];
    const tg = createTelegramBridge({
      configPath: path.join(dir, "tg2.json"),
      fetchImpl: async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(String(init?.body || "{}")) as { text?: string };
        if (body.text) sentTexts.push(body.text);
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
      getHardwareTier: () => ({ label: "Workstation Pro", summary: "32 GB RAM", freeRamGb: 20, ramGb: 32 }),
      getDocBrain: () => ({
        status: async () => ({ ok: true, totalDocs: 42 }),
        search: async () => ({ ok: true, durationMs: 12, results: [{ title: "faktura.pdf", snippet: "MOSFET 249 zł" }] }),
      }),
      onIncomingCommand: (p: { type: string; topic?: string; text?: string }) => dispatched.push(p),
    });
    tg.configure({ token: "FAKE_BOT_PAIR_DEMO_0000_1234", enabled: false });
    const pair = tg.generatePairCode();
    expect(pair.code).toMatch(/^\d{6}$/);

    // Zły kod -> odrzucony
    const bad = await tg.handleIncomingUpdate({ message: { chat: { id: 12345 }, text: "/pair 000000" } });
    expect(bad.ok).toBe(false);

    // Poprawny kod -> sparowany
    const good = await tg.handleIncomingUpdate({ message: { chat: { id: 12345 }, text: `/pair ${pair.code}` } });
    expect(good.ok).toBe(true);
    expect(good.action).toBe("paired");
    expect(tg.status().pairedChatCount).toBe(1);

    // /status
    const stRes = await tg.handleIncomingUpdate({ message: { chat: { id: 12345 }, text: "/status" } });
    expect(stRes.ok).toBe(true);
    expect(sentTexts.some((t) => t.includes("Workstation Pro") && t.includes("42 dokumentów"))).toBe(true);

    // /szukaj
    const sRes = await tg.handleIncomingUpdate({ message: { chat: { id: 12345 }, text: "/szukaj MOSFET" } });
    expect(sRes.ok).toBe(true);
    expect(sentTexts.some((t) => t.includes("faktura.pdf"))).toBe(true);

    // /rada
    const rRes = await tg.handleIncomingUpdate({ message: { chat: { id: 12345 }, text: "/rada Serwis e-bike" } });
    expect(rRes.ok).toBe(true);
    expect(dispatched.some((d) => d.type === "boardroom" && d.topic === "Serwis e-bike")).toBe(true);

    // Zwykła wiadomość -> ask
    const aRes = await tg.handleIncomingUpdate({ message: { chat: { id: 12345 }, text: "Jakie mam plany?" } });
    expect(aRes.ok).toBe(true);
    expect(dispatched.some((d) => d.type === "ask" && d.text === "Jakie mam plany?")).toBe(true);
  });

  it("4. Telegram Bridge blokuje /ekran gdy aktywne okno wygląda na poufne (hasło/bank)", async () => {
    const dir = makeTempDir();
    const sentTexts: string[] = [];
    const tg = createTelegramBridge({
      configPath: path.join(dir, "tg3.json"),
      fetchImpl: async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(String(init?.body || "{}")) as { text?: string };
        if (body.text) sentTexts.push(body.text);
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
      getActiveWindowTitle: async () => "Logowanie - mBank hasło",
      captureScreenPngBuffer: async () => Buffer.from([1, 2, 3]),
    });
    tg.configure({ token: "FAKE_BOT_SCR_DEMO_0000_5678", ownerChatId: "777", enabled: false });
    const res = await tg.handleIncomingUpdate({ message: { chat: { id: 777 }, text: "/ekran" } });
    expect(res.ok).toBe(false);
    expect(res.action).toBe("screen_blocked");
    expect(sentTexts.some((t) => t.includes("RiskGuard"))).toBe(true);
  });

  it("5. splitTelegramText dzieli długie odpowiedzi na części <= 3800 znaków", () => {
    const long = "Ala ma kota.\n".repeat(600);
    const parts = splitTelegramText(long, 3800);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(3800);
    }
  });

  it("6. extractWakeCommand rozpoznaje polskie frazy wybudzające i ignoruje zwykłe zdania", () => {
    const w1 = extractWakeCommand("Hej Jarvis");
    expect(w1.triggered).toBe(true);
    expect(w1.remainder).toBe("");

    const w2 = extractWakeCommand("Hej Jarvis, sprawdź moje faktury za marzec");
    expect(w2.triggered).toBe(true);
    expect(w2.remainder).toContain("sprawdź moje faktury");

    const w3 = extractWakeCommand("Słuchaj Jarvis otwórz terminal");
    expect(w3.triggered).toBe(true);
    expect(w3.remainder).toBe("otwórz terminal");

    const w4 = extractWakeCommand("Dżarwis jaka jest pogoda");
    expect(w4.triggered).toBe(true);
    expect(w4.remainder).toBe("jaka jest pogoda");

    const miss1 = extractWakeCommand("Zupełnie zwykła rozmowa przy biurku bez hasła");
    expect(miss1.triggered).toBe(false);

    const miss2 = extractWakeCommand("Dzisiaj oglądałem bardzo długi film o różnych systemach gdzie pojawił się jarvis jako postać");
    expect(miss2.triggered).toBe(false);
  });

  it("7. desktopWakeWord bezpiecznie obsługuje brak SpeechRecognition w Node", () => {
    const st = startDesktopWakeWord();
    expect(st.enabled).toBe(true);
    expect(getDesktopWakeState().supported).toBe(false);
    expect(st.error).toContain("SpeechRecognition");
  });

  it("8. migrate-to-new-pc generuje czysty pakiet instalacyjny bez żadnych kluczy API", () => {
    const dir = makeTempDir();
    const res = buildMigrationPack({ outputDir: dir });
    expect(res.ok).toBe(true);
    const sh = fs.readFileSync(path.join(dir, "install-on-new-pc.sh"), "utf8");
    const md = fs.readFileSync(path.join(dir, "MIGRACJA_INSTRUKCJA_PL.md"), "utf8");
    expect(sh).toContain("avx2");
    expect(sh).toContain("JARVIS_LICENSE_REQUIRED=false npm run build");
    expect(md).toContain("WORKSTATION_PRO");
    expect(sh + md).not.toMatch(/(nvapi-|xai-|csk-|AIza[A-Za-z0-9_-]{12,})/);
  });

  it("9. ShowcaseWorkspace ma prawdziwy mikrofon LIVE_MIC w Zamku Głosowym", () => {
    const sw = readRel("src/components/ShowcaseWorkspace.tsx");
    expect(sw).toContain("captureLiveMicVoiceprintSample");
    expect(sw).toContain("voicelock-enroll-mic-btn");
    expect(sw).toContain("voicelock-verify-mic-btn");
  });

  it("10. Nowe narzędzia są wyłącznie w LIVE_VOICE_DESKTOP_TOOLS z poprawnym RISK, a CORE <= 62", () => {
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("telegram_notify_owner")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("desktop_wake_word_control")).toBe(true);
    expect(LIVE_VOICE_DESKTOP_TOOLS.has("prepare_pc_migration_pack")).toBe(true);
    expect(riskOf("telegram_notify_owner")).toBe("outbound");
    expect(riskOf("desktop_wake_word_control")).toBe("write");
    expect(riskOf("prepare_pc_migration_pack")).toBe("write");
  });

  it("11. Kontrakt ES2019 safe dla nowych/zmodyfikowanych plików w src/", () => {
    const files = [
      "src/lib/desktopWakeWord.ts",
      "src/components/workspace/WorkspaceStatusBar.tsx",
      "src/components/IntegrationsHub.tsx",
    ];
    for (const rel of files) {
      const txt = readRel(rel);
      expect(txt, rel).not.toMatch(/\(\?<=|\(\?<!/);
      expect(txt, rel).not.toMatch(/\\p\{/);
      expect(txt, rel).not.toContain(".replaceAll(");
    }
  });
});
