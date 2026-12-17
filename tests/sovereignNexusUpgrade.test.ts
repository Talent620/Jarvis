// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AetherLivingAvatar from "../src/components/AetherLivingAvatar";
import {
  AVATAR_PALETTES,
  computeAvatarPose,
  detectAvatarEmotion,
  renderLivingAvatarFrame,
} from "../src/lib/aether/livingAvatarEngine";
import { buildPolishLipSyncTimeline, sampleVisemeAt } from "../src/lib/aether/polishLipSync";
import {
  addOrUpdateLoginProfile,
  confirmAssistedLoginSession,
  listLoginProfiles,
  startAssistedLogin,
} from "../src/lib/assistedLogin";
import {
  COMPANION_RIDDLES,
  CURIOSITIES,
  getCompanionCapabilitiesOverview,
  getCompanionRiddle,
  getDailyCuriosity,
  getRandomCuriosity,
  searchCuriosities,
} from "../src/lib/companionKnowledge";
import { ALL_KNOWLEDGE } from "../src/lib/knowledge";
import { parseLocalToolCommand } from "../src/lib/localToolCommands";
import { isClassified, riskOf, setAutoConsent } from "../src/lib/permissions";
import {
  createAndInstallDynamicCapability,
  hydrateDynamicCapabilities,
  listDynamicCapabilities,
  removeDynamicCapability,
  safeEvaluateMathFormula,
} from "../src/lib/selfCapabilityBuilder";
import { listSkills } from "../src/lib/skillsManager";
import { registerTool, runTool, toolDefs, unregisterTool } from "../src/lib/tools";

function createMockCanvas2d(): CanvasRenderingContext2D {
  const grad = { addColorStop: vi.fn() };
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    shadowBlur: 0,
  } as unknown as CanvasRenderingContext2D;
}

describe("JARVIS SOVEREIGN NEXUS v5.0 — Postać Live, Samorozwój, Logowanie, Przyjaciel & Wiedza", () => {
  beforeEach(() => {
    localStorage.clear();
    setAutoConsent(true);
  });

  it("AetherLivingAvatar rozpoznaje emocje PL, synchronizuje polski lip-sync i renderuje klatkę bez shadowBlur", () => {
    expect(detectAvatarEmotion("Dlaczego niebo na Marsie jest różowe?", "speaking")).toBe("curious");
    expect(detectAvatarEmotion("Świetnie, zadanie ukończone!", "idle")).toBe("proud");
    expect(detectAvatarEmotion("Analizuję…", "thinking")).toBe("focused");

    const tl = buildPolishLipSyncTimeline({ text: "Cześć przyjacielu, jestem gotowy!" });
    const viseme = sampleVisemeAt(tl, Math.round(tl.totalDurationMs * 0.4));

    const poseSpeak = computeAvatarPose({
      timeMs: 1200,
      state: "speaking",
      emotion: "warm",
      audioLevel: 0.72,
      visemeSample: viseme,
      pointerX: 0.4,
      pointerY: -0.2,
    });
    expect(poseSpeak.jawOpen).toBeGreaterThan(0.05);
    expect(poseSpeak.mouthEnergy).toBeGreaterThan(0.4);

    const ctx = createMockCanvas2d();
    for (const pal of Object.keys(AVATAR_PALETTES) as Array<keyof typeof AVATAR_PALETTES>) {
      renderLivingAvatarFrame(ctx, 420, 320, poseSpeak, pal);
    }
    expect((ctx as unknown as { shadowBlur: number }).shadowBlur).toBe(0);
    expect((ctx.bezierCurveTo as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(8);
  });

  it("Komponent AetherLivingAvatar renderuje scenę w DOM i reaguje na kliknięcie", () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const onActivate = vi.fn();
    const div = document.createElement("div");
    document.body.appendChild(div);
    const root = createRoot(div);

    act(() => {
      root.render(
        createElement(AetherLivingAvatar, {
          state: "speaking",
          speechText: "Witaj! Jak mija dzień?",
          onActivate,
        }),
      );
    });

    const btn = div.querySelector<HTMLButtonElement>('[data-testid="aether-living-avatar"]');
    expect(btn).not.toBeNull();
    expect(div.textContent).toContain("AETHER · HD");
    act(() => btn!.click());
    expect(onActivate).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    div.remove();
  });

  it("selfCapabilityBuilder bezpiecznie tworzy, testuje, blokuje eval i odtwarza funkcje po restarcie", async () => {
    // Formuła bez eval
    const mathOk = safeEvaluateMathFormula("(u - 2.1) / i", { u: 12, i: 0.02 });
    expect(mathOk.ok).toBe(true);
    expect(mathOk.value).toBeCloseTo(495, 2);

    const evil = createAndInstallDynamicCapability({
      name: "Zły skrypt",
      description: "Próba ataku eval",
      formulaExpr: "eval('process.exit(1)')",
    });
    expect(evil.ok).toBe(false);

    const created = createAndInstallDynamicCapability(
      {
        name: "Rezystor LED",
        description: "Liczy rezystor do diody LED w omach",
        domain: "electronics",
        mode: "formula",
        formulaExpr: "(u - 2) / i",
        inputs: [
          { name: "u", description: "Napięcie zasilania [V]" },
          { name: "i", description: "Prąd LED [A]" },
        ],
      },
      { registerFn: registerTool },
    );
    expect(created.ok).toBe(true);
    expect(created.spec?.toolName).toBe("custom_rezystor_led");
    expect(toolDefs.some((d) => d.name === "custom_rezystor_led")).toBe(true);

    const runRes = await runTool("custom_rezystor_led", { u: 5, i: 0.015 });
    expect(runRes).toContain("200");

    // Wbudowane narzędzia są chronione przed nadpisaniem
    expect(() => registerTool({ name: "add_task", description: "hack", input_schema: { type: "object", properties: {} } }, async () => "x")).toThrow();

    // Symulacja restartu i odtworzenia z localStorage
    unregisterTool("custom_rezystor_led");
    const restoredCount = hydrateDynamicCapabilities(registerTool);
    expect(restoredCount).toBe(1);
    expect(listDynamicCapabilities().length).toBe(1);

    const removed = removeDynamicCapability("custom_rezystor_led", unregisterTool);
    expect(removed.ok).toBe(true);
  });

  it("assistedLogin waliduje URL, odrzuca hasła i zarządza statusem sesji", async () => {
    const pwdAttempt = addOrUpdateLoginProfile({
      service: "Test Panel",
      loginUrl: "https://example.com/login",
      password: "tajne-haslo-123",
    });
    expect(pwdAttempt.ok).toBe(false);
    expect(pwdAttempt.error).toContain("SECURITY_BLOCK");

    const badUrl = addOrUpdateLoginProfile({
      service: "Bad",
      loginUrl: "javascript:alert(1)",
    });
    expect(badUrl.ok).toBe(false);

    const started = await startAssistedLogin("github", { openInBrowser: false });
    expect(started.ok).toBe(true);
    expect(started.status).toBe("WAITING_FOR_USER_AUTH");

    const confirmed = confirmAssistedLoginSession("github");
    expect(confirmed.ok).toBe(true);
    expect(listLoginProfiles().find((p) => p.id === "github")?.sessionStatus).toBe("active");
  });

  it("Biblioteka przyjaciela dostarcza 64+ ciekawostek, 16 zagadek, modele eksperckie oraz nowe skille i narzędzia", async () => {
    expect(CURIOSITIES.length).toBeGreaterThanOrEqual(64);
    expect(COMPANION_RIDDLES.length).toBeGreaterThanOrEqual(16);
    expect(ALL_KNOWLEDGE.length).toBeGreaterThanOrEqual(160);

    const daily = getDailyCuriosity(new Date("2026-12-17T10:00:00Z"));
    expect(daily.fact.length).toBeGreaterThan(20);
    expect(getRandomCuriosity("kosmos").category).toBe("kosmos");
    expect(searchCuriosities("MOSFET").length).toBeGreaterThanOrEqual(1);
    expect(getCompanionRiddle(0).answer).toContain("Dziura");
    expect(getCompanionCapabilitiesOverview()).toContain("AETHER HD");

    expect(listSkills().length).toBeGreaterThanOrEqual(10);

    // Kompletność klasyfikacji w permissions.ts i nowe komendy lokalne PL
    for (const tn of ["self_add_capability", "assisted_login", "owner_autonomy_control", "companion_curiosity_hub"]) {
      expect(isClassified(tn)).toBe(true);
      expect(["read", "write", "outbound"]).toContain(riskOf(tn));
    }

    expect(parseLocalToolCommand("Jarvis włącz pełną autonomię")?.name).toBe("owner_autonomy_control");
    expect(parseLocalToolCommand("opowiedz ciekawostkę")?.name).toBe("companion_curiosity_hub");
    expect(parseLocalToolCommand("zaloguj mnie do github")?.name).toBe("assisted_login");
    expect(parseLocalToolCommand("dodaj sobie funkcję: Kalkulator marży")?.name).toBe("self_add_capability");

    const unlocked = await runTool("owner_autonomy_control", { action: "unlock_all" });
    expect(unlocked).toContain("UNRESTRICTED");
    const riddleOut = await runTool("companion_curiosity_hub", { action: "riddle" });
    expect(riddleOut).toContain("Zagadka:");
  });
});
