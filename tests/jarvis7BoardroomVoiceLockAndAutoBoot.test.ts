import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  getUnifiedBootSnapshot,
  resetUnifiedBootForTests,
  runUnifiedBootAutoConnect,
  subscribeUnifiedBoot,
} from "../src/lib/autoBootConnect";
import {
  BOARDROOM_SPEAKERS,
  playBoardroomDebateAudio,
  runBoardroomDebate,
} from "../src/lib/omni/boardroomDebate";
import {
  buildProfile,
  cosine,
  embed,
  enrollOwnerVoiceProfile,
  getOwnerVoiceLockState,
  matchScore,
  melBands,
  resetVoiceLockForTests,
  runVoiceLockDemoCheck,
  setOwnerVoiceLockEnabled,
  verifySpeakerVoice,
} from "../src/lib/voiceprint";
import { LIVE_VOICE_CORE_TOOLS, LIVE_VOICE_DESKTOP_TOOLS } from "../src/lib/liveVoice";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { isClassified } from "../src/lib/permissions";
import { store } from "../src/lib/store";

describe("JARVIS 7.0 — Auto-Boot Connect, Rada Nadzorcza Dwóch Głosów & Zamek Głosowy Szefa", () => {
  beforeEach(() => {
    resetUnifiedBootForTests();
    resetVoiceLockForTests();
    store.setSettings({ provider: "auto", model: "auto", zeroKeyCloudEnabled: true });
  });

  // 1. Unified Boot Auto-Connect
  it("1. runUnifiedBootAutoConnect aktywuje pełną autonomię, głos, API i publikuje spójny snapshot", async () => {
    let seen = 0;
    const unsub = subscribeUnifiedBoot(() => { seen += 1; });
    const snap = await runUnifiedBootAutoConnect({ skipIntegrationProbe: true, skipDrivePull: true });
    unsub();
    expect(seen).toBeGreaterThanOrEqual(2);
    expect(snap.initialized).toBe(true);
    expect(snap.apiReady).toBe(true);
    expect(snap.autonomyReady).toBe(true);
    expect(snap.voiceReady).toBe(true);
    expect(snap.allConnected).toBe(true);
    expect(getUnifiedBootSnapshot().initialized).toBe(true);
  });

  it("2. runUnifiedBootAutoConnect zwraca listę opcjonalnych darmowych kluczy do powiększenia puli 0 zł", async () => {
    const snap = await runUnifiedBootAutoConnect({ skipIntegrationProbe: true, skipDrivePull: true });
    expect(Array.isArray(snap.missingOptionalFreeKeys)).toBe(true);
    for (const item of snap.missingOptionalFreeKeys) {
      expect(item.url.startsWith("https://")).toBe(true);
    }
  });

  it("3. credentialVault przełącza martwe domyślne gemini bez klucza na nvidia z .env", () => {
    const src = readFileSync(resolve(process.cwd(), "src/lib/credentialVault.ts"), "utf8");
    expect(src).toContain('activeProv === "gemini"');
    expect(src).toContain("activeEnvMissing");
    expect(src).toContain('patch.provider = "nvidia"');
  });

  // 2. Rada Nadzorcza Dwóch Głosów
  it("4. BOARDROOM_SPEAKERS definiuje dwa kontrastowe polskie głosy neuronowe (Marek vs Zofia)", () => {
    expect(BOARDROOM_SPEAKERS.strateg.voice).toBe("pl-PL-MarekNeural");
    expect(BOARDROOM_SPEAKERS.auditor.voice).toBe("pl-PL-ZofiaNeural");
    expect(BOARDROOM_SPEAKERS.strateg.accentHex).not.toBe(BOARDROOM_SPEAKERS.auditor.accentHex);
  });

  it("5. runBoardroomDebate (business) tworzy 6 naprzemiennych tur opartych na 1000 klientach Monte Carlo", async () => {
    const sess = await runBoardroomDebate({
      topic: "Kurs automatyzacji AI dla firm po 299 zł",
      targetPricePln: 299,
      seed: 42,
    });
    expect(sess.turns.length).toBe(6);
    expect(sess.turns.map((t) => t.speaker)).toEqual([
      "strateg", "auditor", "strateg", "auditor", "strateg", "auditor",
    ]);
    expect(sess.turns.map((t) => t.voice)).toEqual([
      "pl-PL-MarekNeural", "pl-PL-ZofiaNeural",
      "pl-PL-MarekNeural", "pl-PL-ZofiaNeural",
      "pl-PL-MarekNeural", "pl-PL-ZofiaNeural",
    ]);
    expect(sess.forkReport.crowd.totalSimulated).toBe(1000);
    expect(sess.socraticQuestion.length).toBeGreaterThan(20);
  });

  it("6. runBoardroomDebate (engineering) przełącza argumentację na fizykę MOSFET i bezpieczeństwo", async () => {
    const sess = await runBoardroomDebate({
      topic: "Sterownik PWM 12V 8A MOSFET do silnika DC",
      domain: "engineering",
      seed: 7,
    });
    expect(sess.domain).toBe("engineering");
    expect(sess.turns[0].text).toContain("przeżywalność");
    expect(sess.turns[5].text).toContain("230 V AC");
  });

  it("7. playBoardroomDebateAudio naprzemiennie wywołuje głosy MarekNeural / ZofiaNeural", async () => {
    const sess = await runBoardroomDebate({ topic: "Szablon CRM po 199 zł", seed: 1 });
    const voicesUsed: string[] = [];
    const res = await playBoardroomDebateAudio(sess, {
      speakImpl: async (_txt, s) => {
        voicesUsed.push(String(s.colabTtsVoice || ""));
      },
    });
    expect(res.aborted).toBe(false);
    expect(res.playedTurns).toBe(6);
    expect(voicesUsed.filter((v) => v === "pl-PL-MarekNeural").length).toBe(3);
    expect(voicesUsed.filter((v) => v === "pl-PL-ZofiaNeural").length).toBe(3);
  });

  it("8. playBoardroomDebateAudio natychmiast przerywa debatę po AbortSignal (barge-in)", async () => {
    const sess = await runBoardroomDebate({ topic: "Sklep z falownikami", seed: 2 });
    const ctrl = new AbortController();
    let calls = 0;
    const res = await playBoardroomDebateAudio(sess, {
      signal: ctrl.signal,
      speakImpl: async () => {
        calls += 1;
        if (calls === 2) ctrl.abort();
      },
    });
    expect(res.aborted).toBe(true);
    expect(calls).toBe(2);
  });

  // 3. Głosowy Zamek Szefa (Voiceprint Lock)
  it("9. wszystkie klasyczne eksporty voiceprint.ts pozostają kompatybilne", () => {
    const fakeFreq = Float32Array.from({ length: 128 }, (_, i) => -70 + (i % 16) * 2);
    const b = melBands(fakeFreq, 48000, 12);
    const p = buildProfile([b, b]);
    const e = embed([b]);
    expect(matchScore(p, e)).toBeGreaterThanOrEqual(0.99);
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
  });

  it("10. enrollOwnerVoiceProfile + verifySpeakerVoice akceptuje właściciela i odrzuca obcy głos", () => {
    const ownerSample = [0.9, 0.8, 0.6, 0.4, 0.2, 0.0, -0.3, -0.5, -0.7, -0.8, -0.6, -0.4];
    const guestSample = [-0.9, -0.5, 0.2, 0.8, 0.9, 0.7, 0.4, -0.1, 0.3, 0.6, -0.2, -0.5];
    const st = enrollOwnerVoiceProfile([ownerSample, ownerSample], "Artur");
    expect(st.enabled).toBe(true);
    expect(st.enrolled).toBe(true);

    const okRes = verifySpeakerVoice(ownerSample);
    expect(okRes.ok).toBe(true);
    expect(okRes.verdict).toBe("OWNER_VERIFIED");

    const denyRes = verifySpeakerVoice(guestSample, { sensitiveAction: "finanse ImPULS" });
    expect(denyRes.ok).toBe(false);
    expect(denyRes.verdict).toBe("GUEST_MODE");
    expect(denyRes.message).toContain("finanse ImPULS");
    expect(denyRes.message).toContain("Szefa");
  });

  it("11. runVoiceLockDemoCheck oznacza wynik jawnie jako demo_simulation", () => {
    const guest = runVoiceLockDemoCheck("guest");
    expect(guest.ok).toBe(false);
    expect(guest.mode).toBe("demo_simulation");
    expect(guest.verdict).toBe("GUEST_MODE");

    const owner = runVoiceLockDemoCheck("owner");
    expect(owner.ok).toBe(true);
    expect(owner.mode).toBe("demo_simulation");
    expect(owner.verdict).toBe("OWNER_VERIFIED");

    const toggled = setOwnerVoiceLockEnabled(false);
    expect(toggled.enabled).toBe(false);
    expect(getOwnerVoiceLockState().enabled).toBe(false);
  });

  // 4. Kontrakty narzędzi, ES2019 i CSS
  it("12. boardroom_debate_run i voice_owner_lock są w RISK oraz wyłącznie w LIVE_VOICE_DESKTOP_TOOLS", () => {
    for (const name of ["boardroom_debate_run", "voice_owner_lock"]) {
      expect(isClassified(name), name).toBe(true);
      expect(LIVE_VOICE_DESKTOP_TOOLS.has(name), name).toBe(true);
      expect(LIVE_VOICE_CORE_TOOLS.has(name), name).toBe(false);
    }
    expect(LIVE_VOICE_CORE_TOOLS.size).toBeLessThanOrEqual(62);
  });

  it("13. parseLocalToolCommand rozpoznaje nowe komendy 0 ms dla Rady i Zamka", () => {
    expect(parseLocalToolCommand("zwołaj radę nadzorczą kurs AI 299 zł")?.name).toBe("boardroom_debate_run");
    expect(parseLocalToolCommand("rada nadzorcza: sklep z falownikami")?.name).toBe("boardroom_debate_run");
    expect(parseLocalToolCommand("zamek głosowy status")?.name).toBe("voice_owner_lock");
    expect(parseLocalToolCommand("przetestuj głos gościa")?.name).toBe("voice_owner_lock");
    expect(parseLocalToolCommand("włącz zamek głosowy")?.name).toBe("voice_owner_lock");
  });

  it("14. nowe pliki TS/TSX spełniają twarde zasady ES2019 (zero lookbehind, Unicode escape, replaceAll, at)", () => {
    const files = [
      "src/lib/autoBootConnect.ts",
      "src/lib/omni/boardroomDebate.ts",
      "src/lib/voiceprint.ts",
      "src/components/workspace/WorkspaceStatusBar.tsx",
    ];
    for (const f of files) {
      const s = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(s, f).not.toMatch(/\(\?<[=!]/);
      expect(s, f).not.toMatch(/\\p\{/);
      expect(s, f).not.toMatch(/\.replaceAll\(/);
      expect(s, f).not.toMatch(/\.at\(/);
    }
  });

  it("15. adaptiveCommandCenter.css (Obsidian Studio 2.2) nie używa ciężkiego backdrop-filter: blur ani :has()/:where()", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles/adaptiveCommandCenter.css"), "utf8");
    const marker = "Obsidian Sovereign Studio 2.2";
    const idx = css.indexOf(marker);
    expect(idx).toBeGreaterThan(-1);
    const section = css.slice(idx);
    expect(section).not.toMatch(/backdrop-filter\s*:\s*blur/i);
    expect(section).not.toMatch(/:has\(|:where\(/);
  });

  it("16. WorkspaceStatusBar subskrybuje store i unified boot oraz pokazuje pigułę Wszystko podłączone", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/workspace/WorkspaceStatusBar.tsx"), "utf8");
    expect(src).toContain("subscribeUnifiedBoot");
    expect(src).toContain("store.subscribe");
    expect(src).toContain("Wszystko podłączone");
  });
});
