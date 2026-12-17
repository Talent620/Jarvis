import { describe, expect, it } from "vitest";
import {
  dcWireAndFuse,
  filamentEstimate,
  heatsinkRequirement,
  ledResistor,
  mosfetPwmLosses,
  nearestE24,
  voltageDivider,
} from "../../src/lib/omni/expertCalc";
import { buildRightHandDirective, DEFAULT_RIGHT_HAND_PROFILE, sanitizeBotPhrases } from "../../src/lib/omni/humanCore";
import { critiqueResponse } from "../../src/lib/omni/jarvisCritic";
import { SplitBrainVoiceCoordinator } from "../../src/lib/omni/splitBrainVoice";
import { VoiceConsentGate } from "../../src/lib/omni/voiceConsent";
import { cleanLiveText } from "../../src/lib/liveVoice";

describe("JARVIS Omni P4 — Kalkulatory eksperckie (expertCalc.ts)", () => {
  it("1. nearestE24 zwraca najbliższy lub >= z szeregu E24", () => {
    expect(nearestE24(460, true)).toBe(470);
    expect(nearestE24(1020, false)).toBe(1000);
    expect(nearestE24(-5)).toBe(0);
  });

  it("2. voltageDivider liczy dokładnie napięcie wyjściowe i prąd", () => {
    const r = voltageDivider({ vIn: 12, r1Ohm: 10000, r2Ohm: 10000 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.vOut).toBe(6);
      expect(r.currentMa).toBeCloseTo(0.6, 3);
    }
  });

  it("3. voltageDivider blokuje 230V AC kodem HIGH_VOLTAGE_AC_BLOCKED", () => {
    const r = voltageDivider({ vIn: 230, r1Ohm: 100000, r2Ohm: 1000, ac: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("HIGH_VOLTAGE_AC_BLOCKED");
  });

  it("4. voltageDivider odrzuca zerową lub ujemną rezystancję", () => {
    const r = voltageDivider({ vIn: 12, r1Ohm: 0, r2Ohm: 1000 });
    expect(r.ok).toBe(false);
  });

  it("5. ledResistor dobiera E24 i rekomendowaną moc dla 12V LED", () => {
    const r = ledResistor({ vSupply: 12, vForward: 2.0, currentMa: 20 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rExactOhm).toBe(500);
      expect(r.rStandardE24Ohm).toBe(510);
      expect(r.recommendedWattageW).toBeGreaterThanOrEqual(0.25);
    }
  });

  it("6. ledResistor odrzuca zbyt niskie napięcie zasilania", () => {
    const r = ledResistor({ vSupply: 2.0, vForward: 3.2, currentMa: 15 });
    expect(r.ok).toBe(false);
  });

  it("7. mosfetPwmLosses liczy straty przewodzenia oraz przełączania PWM", () => {
    const r = mosfetPwmLosses({ currentA: 12, rdsOnMOhm: 17.5, freqHz: 25000, dutyCycle: 0.8, vSupply: 24 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.pConductionW).toBeGreaterThan(2);
      expect(r.pSwitchingW).toBeGreaterThan(0.3);
      expect(r.heatsinkRecommended).toBe(true);
    }
  });

  it("8. mosfetPwmLosses blokuje niebezpieczne napięcie > 60V DC", () => {
    const r = mosfetPwmLosses({ currentA: 5, rdsOnMOhm: 20, freqHz: 10000, vSupply: 110 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("HIGH_VOLTAGE_AC_BLOCKED");
  });

  it("9. heatsinkRequirement zwraca maxRthSa i flagę radiatora", () => {
    const r = heatsinkRequirement({ powerW: 6, tMaxC: 100, tAmbientC: 35, rthJc: 1.5, rthCs: 0.5 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.maxRthSa).toBeCloseTo(8.83, 2);
      expect(r.heatsinkNeeded).toBe(true);
    }
  });

  it("10. dcWireAndFuse dobiera bezpieczny przekrój przewodu i bezpiecznik DC", () => {
    const r = dcWireAndFuse({ currentA: 10, lengthMetersOneWay: 2, voltageV: 12, maxDropPercent: 3 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.recommendedFuseA).toBe(15);
      expect(r.recommendedAwgMm2).toBeGreaterThanOrEqual(2.5);
      expect(r.voltageDropPercent).toBeLessThanOrEqual(3);
    }
  });

  it("11. filamentEstimate wylicza masę, metry i koszt PETG", () => {
    const r = filamentEstimate({ volumeCm3: 48, material: "PETG", infillRatio: 0.35, pricePerKgPln: 80 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.massGrams).toBeGreaterThan(30);
      expect(r.filamentMeters).toBeGreaterThan(10);
      expect(r.estimatedMinutes).toBeGreaterThan(30);
      expect(r.materialCostPln).toBeGreaterThan(2);
    }
  });
});

describe("JARVIS Omni P4 — Human Core i filtr anty-botowy (humanCore.ts)", () => {
  it("12. sanitizeBotPhrases usuwa sztuczny wstęp 'Jako model językowy...'", () => {
    const out = sanitizeBotPhrases("Jako model językowy nie mam ciała. Tranzystor IRFZ44N wytrzyma 55 V.");
    expect(out).toBe("Tranzystor IRFZ44N wytrzyma 55 V.");
  });

  it("13. sanitizeBotPhrases usuwa frazę powitalną 'Oczywiście, z przyjemnością pomogę!' oraz zakończenie", () => {
    const out = sanitizeBotPhrases(
      "Oczywiście, z przyjemnością pomogę! Rezystor to 470 omów. W razie dodatkowych pytań jestem do dyspozycji.",
    );
    expect(out).toBe("Rezystor to 470 omów.");
  });

  it("14. cleanLiveText w liveVoice.ts integruje sanitizeBotPhrases i oczyszcza pseudo-kod", () => {
    const out = cleanLiveText("Oczywiście, już pomagam: Napięcie wynosi 24 V.\n```tool_code\nprint(1)\n```");
    expect(out).toBe("Napięcie wynosi 24 V.");
  });

  it("15. buildRightHandDirective zwraca profil Prawa Ręka w języku polskim", () => {
    const dir = buildRightHandDirective({ ownerName: "Artur", hostLabel: "OptiPlex 7010", focusMode: true });
    expect(dir).toContain("Artur");
    expect(dir).toContain("OptiPlex 7010");
    expect(DEFAULT_RIGHT_HAND_PROFILE.roleTitle).toContain("Prawa Ręka");
  });
});

describe("JARVIS Omni P4 — Jarvis Critic (jarvisCritic.ts)", () => {
  it("16. blokuje poradę bezpośredniego podłączenia do 230V AC", () => {
    const v = critiqueResponse({ draft: "Podłącz bezpośrednio przewód L do sieci 230V AC i przekaźnika." });
    expect(v.approved).toBe(false);
    expect(v.issues.some((i) => i.code === "MAINS_230V_UNSAFE")).toBe(true);
    expect(v.revisedText).toContain("ZABLOKOWANO");
  });

  it("17. blokuje raport wykonania operacji sprzętowej bez STATE ACK", () => {
    const v = critiqueResponse({
      draft: "Przekaźnik wentylatora został włączony.",
      hardwareActionAttempted: true,
      hasStateAck: false,
      isSimulated: false,
    });
    expect(v.approved).toBe(false);
    expect(v.issues.some((i) => i.code === "MISSING_STATE_ACK")).toBe(true);
  });

  it("18. akceptuje akcję sprzętową gdy obecny jest STATE ACK", () => {
    const v = critiqueResponse({
      draft: "Przekaźnik wentylatora włączony (STATE ACK odebrany).",
      hardwareActionAttempted: true,
      hasStateAck: true,
    });
    expect(v.approved).toBe(true);
    expect(v.issues).toHaveLength(0);
  });

  it("19. wymusza znacznik [SIMULATED] dla symulatora bez flagi blokującej", () => {
    const v = critiqueResponse({
      draft: "Temperatura w warsztacie wynosi 23.4 C.",
      hardwareActionAttempted: true,
      isSimulated: true,
    });
    expect(v.approved).toBe(true);
    expect(v.revisedText.startsWith("[SIMULATED]")).toBe(true);
  });

  it("20. ostrzega gdy parametry datasheet nie mają cytowania", () => {
    const v = critiqueResponse({
      draft: "Układ obsługuje 100 A w temperaturze 175 C.",
      requiresCitation: true,
      citations: [],
    });
    expect(v.issues.some((i) => i.code === "UNGROUNDED_DATASHEET_CLAIM")).toBe(true);
  });
});

describe("JARVIS Omni P4 — Split-Brain Voice & Voice Consent Gate", () => {
  it("21. SplitBrainVoiceCoordinator odpowiada < 250 ms i uruchamia workera w tle", async () => {
    const coord = new SplitBrainVoiceCoordinator();
    const ack = coord.submitVoiceCommand("Przeszukaj dokumentację IRFZ44N i policz straty", async () => {
      await new Promise((r) => setTimeout(r, 15));
      return "Straty obliczone: 2.1 W.";
    });
    expect(ack.ackLatencyMs).toBeLessThan(250);
    expect(ack.deepRequired).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(coord.getTask(ack.taskId)?.status).toBe("DONE");
    expect(coord.getTask(ack.taskId)?.resultText).toBe("Straty obliczone: 2.1 W.");
  });

  it("22. bargeIn przerywa aktywne zadania głosowe w tle", async () => {
    const coord = new SplitBrainVoiceCoordinator();
    const ack = coord.submitVoiceCommand("Długie badanie", async (signal) => {
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, 500);
        signal.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new Error("aborted"));
        });
      });
      return "ok";
    });
    const cancelled = coord.bargeIn("Stop, zmiana tematu");
    expect(cancelled).toBe(1);
    expect(coord.getTask(ack.taskId)?.status).toBe("CANCELLED");
    expect(coord.listActive()).toHaveLength(0);
  });

  it("23. VoiceConsentGate odrzuca samo 'tak' dla ryzyka FINANCIAL", () => {
    const gate = new VoiceConsentGate();
    const ch = gate.createChallenge({ action: "Publikacja kampanii", riskLevel: "FINANCIAL", now: 1000, fixedCode: "4821" });
    const v1 = gate.verify({ challengeId: ch.challengeId, spokenText: "tak", now: 2000 });
    expect(v1.approved).toBe(false);
    expect(v1.reason).toContain("4821");
  });

  it("24. VoiceConsentGate akceptuje kod i blokuje powtórzenie (anti-replay)", () => {
    const gate = new VoiceConsentGate();
    const ch = gate.createChallenge({ action: "Wgranie G-code i grzanie stołu", riskLevel: "SYSTEM", now: 1000, fixedCode: "7390" });
    const ok = gate.verify({ challengeId: ch.challengeId, spokenText: "Potwierdzam kod 7390", now: 5000 });
    expect(ok.approved).toBe(true);
    const replay = gate.verify({ challengeId: ch.challengeId, spokenText: "Potwierdzam kod 7390", now: 6000 });
    expect(replay.approved).toBe(false);
    expect(replay.reason).toContain("anti-replay");
  });

  it("25. VoiceConsentGate odrzuca wyzwanie po upływie TTL", () => {
    const gate = new VoiceConsentGate();
    const ch = gate.createChallenge({ action: "Usunięcie archiwum", riskLevel: "DESTRUCTIVE", ttlMs: 10000, now: 1000, fixedCode: "9112" });
    const late = gate.verify({ challengeId: ch.challengeId, spokenText: "9112", now: 25000 });
    expect(late.approved).toBe(false);
    expect(late.reason).toContain("TTL");
  });
});
