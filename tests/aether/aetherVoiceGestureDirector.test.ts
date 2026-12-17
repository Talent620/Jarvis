import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeAllDbs } from "../../portable/core/sqliteQueue.mjs";
import { createOmniService } from "../../portable/omni-service.mjs";
import {
  BUILTIN_GESTURES,
  combineGestures,
  exportGestureJson,
  importGestureJson,
  parseGestureAndRitualCommand,
  sampleGestureAt,
  scaleGestureSpeed,
} from "../../src/lib/aether/gestureDna";
import {
  bargeInReset,
  buildPolishLipSyncTimeline,
  phonemizePolishText,
  sampleVisemeAt,
} from "../../src/lib/aether/polishLipSync";
import { planSemanticScene, validateSceneBlueprint } from "../../src/lib/aether/sceneDirector";
import type { SceneBlueprint } from "../../src/lib/aether/types";

const tempDirs: string[] = [];

function makeTempDir(prefix = "jarvis-aether-f3-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await closeAllDbs();
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("AETHER Etap A2 & A3 — Polski Lip-Sync, Gesture DNA, SceneDirector i pamięć WorldGraph", () => {
  it("polski lip-sync poprawnie fonemizuje wieloznaki (sz, cz, rz, dż, ch, dzi, ą, ę, ł, w) i obsługuje barge-in", () => {
    const tokens = phonemizePolishText("Szczęście, źródło, dżem, chleb i łódź w dzień");
    const phonemes = tokens.map((t) => t.phoneme);
    expect(phonemes).toContain("sz");
    expect(phonemes).toContain("cz");
    expect(phonemes).toContain("ę");
    expect(phonemes).toContain("ź");
    expect(phonemes).toContain("dż");
    expect(phonemes).toContain("ch");
    expect(phonemes).toContain("ł");
    expect(phonemes).toContain("ó");
    expect(phonemes).toContain("w");
    expect(phonemes).toContain("dź");

    const tl = buildPolishLipSyncTimeline({ text: "Pokaż silnik", speakingRate: 1.0 });
    expect(tl.source).toBe("polish_phonemizer");
    expect(tl.totalDurationMs).toBeGreaterThan(200);
    const mid = sampleVisemeAt(tl, Math.round(tl.totalDurationMs * 0.4), 0.7);
    expect(mid.viseme).not.toBe("SIL");

    // Priorytet zewnętrznych markerów TTS
    const extTl = buildPolishLipSyncTimeline({
      text: "A",
      externalMarkers: [{ phoneme: "a", startMs: 0, endMs: 120 }],
    });
    expect(extTl.source).toBe("external_alignment");

    const reset = bargeInReset();
    expect(reset.viseme).toBe("SIL");
    expect(reset.jawOpen).toBe(0);
  });

  it("Gesture DNA wspiera skalowanie tempa, łączenie z ukłonem, eksport/import JSON i parser poleceń", () => {
    const slower = scaleGestureSpeed(BUILTIN_GESTURES.WAVE, 1.5);
    expect(slower.durationMs).toBe(2100);
    expect(slower.version).toBe(2);

    const combined = combineGestures(BUILTIN_GESTURES.WAVE, BUILTIN_GESTURES.BOW, "Powitanie z ukłonem");
    expect(combined.durationMs).toBe(BUILTIN_GESTURES.WAVE.durationMs + BUILTIN_GESTURES.BOW.durationMs);
    const midSample = sampleGestureAt(combined, 1600);
    expect(typeof midSample.headPitch).toBe("number");

    const reimported = importGestureJson(exportGestureJson(combined));
    expect(reimported.name).toBe("Powitanie z ukłonem");

    expect(parseGestureAndRitualCommand("Zrób go wolniej")?.type).toBe("SLOWER");
    expect(parseGestureAndRitualCommand("Połącz go z ukłonem")?.type).toBe("COMBINE_WITH_BOW");
    expect(parseGestureAndRitualCommand("Nazwij go powitanie")).toEqual({ type: "RENAME", name: "powitanie" });
    expect(parseGestureAndRitualCommand("Używaj go podczas powitania")).toEqual({ type: "ASSIGN_RITUAL", trigger: "HELLO" });
  });

  it("AetherSceneDirector wybiera właściwy świat 3D lub TEXT_FIRST i walidator odrzuca niebezpieczny blueprint", () => {
    const snap = {
      activeTasksCount: 3,
      openTasksTitles: ["Zadanie 1", "Zadanie 2"],
      memoryFactsCount: 12,
      shadowCapabilitiesCount: 1,
      backlogCount: 2,
      freeProvidersReady: 2,
    };

    const motorBp = planSemanticScene("Pokaż mi, jak działa silnik DC", snap);
    expect(motorBp.world).toBe("THE_HOLO_WORKSHOP");
    expect(motorBp.shouldOpen3D).toBe(true);
    expect(validateSceneBlueprint(motorBp).valid).toBe(true);

    const orbitBp = planSemanticScene("Pokaż postęp moich zadań i projektów", snap);
    expect(orbitBp.world).toBe("THE_ORBIT");
    expect(orbitBp.objects.length).toBe(2);

    const textBp = planSemanticScene("Ile wynosi 2 plus 2?", snap);
    expect(textBp.shouldOpen3D).toBe(false);
    expect(textBp.mode).toBe("TEXT_FIRST");

    const unsafeBp: SceneBlueprint = {
      ...motorBp,
      title: "<script>alert(1)</script>",
    };
    const checkUnsafe = validateSceneBlueprint(unsafeBp);
    expect(checkUnsafe.valid).toBe(false);
  });

  it("zapisuje preferencje i gesty wyłącznie w istniejącym WorldGraph i wymaga świadomej zgody", async () => {
    const root = makeTempDir();
    const service = await createOmniService({ root, enableUnplugGuard: false, heartbeatMs: 60_000 });
    try {
      await expect(
        service.handle("aether.savePreference", { ownerConsent: false, artDirection: "CELESTIAL_QUARTZ" }),
      ).rejects.toThrow(/świadomej zgody/i);

      await expect(
        service.handle("aether.saveGesture", { ownerConsent: false, gesture: BUILTIN_GESTURES.WAVE }),
      ).rejects.toThrow(/świadomej zgody/i);

      await service.handle("aether.savePreference", {
        ownerConsent: true,
        artDirection: "CELESTIAL_QUARTZ",
        presenceForm: "SYNTH",
        preferredWorld: "THE_HOLO_WORKSHOP",
      });
      await service.handle("aether.saveGesture", {
        ownerConsent: true,
        gesture: BUILTIN_GESTURES.WAVE,
      });

      const prefs = (await service.handle("aether.loadPreferences", {})) as Array<{ value: { artDirection: string } }>;
      expect(prefs.some((p) => p.value?.artDirection === "CELESTIAL_QUARTZ")).toBe(true);

      const gestures = (await service.handle("aether.listGestures", {})) as Array<{ value: { id: string } }>;
      expect(gestures.some((g) => g.value?.id === BUILTIN_GESTURES.WAVE.id)).toBe(true);
    } finally {
      await service.shutdown();
    }
  });
});
