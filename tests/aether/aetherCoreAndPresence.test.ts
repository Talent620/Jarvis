import { describe, expect, it } from "vitest";
import { ART_DIRECTIONS, evaluateArtDirections, getArtDirection } from "../../src/lib/aether/artDirection";
import {
  AutoLodController,
  detectAetherHardwareCapabilities,
  QUALITY_BUDGETS,
} from "../../src/lib/aether/performanceEngine";
import {
  buildPresenceMeshObject,
  evaluatePresenceRig,
  FOREARM_LEN,
  parseExternalHumanModel,
  solveArmAndFingerIk,
  UPPER_ARM_LEN,
} from "../../src/lib/aether/presenceEngine";
import { CinematicMotionEngine, renderAetherFrame } from "../../src/lib/aether/spatialRenderer";

describe("AETHER Etap A1 & A2 — Art Direction, Performance Engine, Renderer & Presence (SYNTH/HUMAN/CORE + IK)", () => {
  it("definiuje 3 warianty Art Direction i wybiera optymalny pod profil sprzętowy", () => {
    expect(Object.keys(ART_DIRECTIONS)).toEqual([
      "ASTRAL_BRONZE_OBSIDIAN",
      "CELESTIAL_QUARTZ",
      "ABYSSAL_BIOLUM",
    ]);
    const hw = detectAetherHardwareCapabilities({
      rendererName: "ANGLE (Google, Vulkan 1.3 (SwiftShader Device))",
      isSoftwareRenderer: true,
    });
    expect(hw.vramIsEstimate).toBe(true);
    expect(hw.recommendedTier).toBe("PERFORMANCE");

    const evalRes = evaluateArtDirections(hw);
    expect(evalRes.winner).toBe("ASTRAL_BRONZE_OBSIDIAN");
    expect(evalRes.ranking.length).toBe(3);
  });

  it("AutoLodController obniża jakość przy wolnych klatkach i przechodzi CORE <-> SYNTH przy contextlost/restored", () => {
    expect(Object.keys(QUALITY_BUDGETS)).toEqual(["ULTRA", "HIGH", "BALANCED", "PERFORMANCE", "CORE"]);
    const lod = new AutoLodController("HIGH");
    expect(lod.getTier()).toBe("HIGH");

    for (let i = 0; i < 8; i++) {
      lod.recordFrameTime(65);
    }
    expect(lod.getTier()).toBe("BALANCED");

    const lostTier = lod.onContextLost();
    expect(lostTier).toBe("CORE");
    expect(lod.getMetrics().lockedByContextLoss).toBe(true);

    const restoredTier = lod.onContextRestored();
    expect(restoredTier).toBe("HIGH");
    expect(lod.getMetrics().lockedByContextLoss).toBe(false);
  });

  it("solveArmAndFingerIk zachowuje stałą długość kości i nie deformuje ramienia nawet dla odległego celu", () => {
    const sh = { x: 0.21, y: 1.16, z: 0 };
    const farTarget = { x: 5.0, y: 2.5, z: 4.0 };
    const pose = solveArmAndFingerIk({
      side: "right",
      shoulderPos: sh,
      targetPos: farTarget,
      upperArmLen: UPPER_ARM_LEN,
      forearmLen: FOREARM_LEN,
    });
    expect(pose.reachable).toBe(false);
    expect(Math.abs(pose.upperArmLen - UPPER_ARM_LEN)).toBeLessThan(0.002);
    expect(Math.abs(pose.forearmLen - FOREARM_LEN)).toBeLessThan(0.002);
  });

  it("SYNTH posiada anatomię, 5 palców, oczy, żuchwę oraz Left/RightHandHoloAnchor, a CORE ma wielopierścieniowe astrolabium", () => {
    const art = getArtDirection("ASTRAL_BRONZE_OBSIDIAN");
    const rig = evaluatePresenceRig({
      form: "SYNTH",
      timeMs: 1200,
      speaking: true,
      jawOpen: 0.65,
      pointTarget3D: { x: 0.42, y: 1.14, z: 0.45 },
    });

    expect(rig.leftHand.fingers.length).toBe(5);
    expect(rig.rightHand.fingers.length).toBe(5);
    expect(rig.rightHand.fingers[1].proximal).toBeLessThan(0.1);
    expect(rig.LeftHandHoloAnchor).toEqual(rig.leftHand.holoAnchor);
    expect(rig.RightHandHoloAnchor).toEqual(rig.rightHand.holoAnchor);

    const synthObj = buildPresenceMeshObject({ rig, art, tier: "HIGH", timeMs: 1200 });
    expect(synthObj.tris.some((t) => t.tag === "eye-l")).toBe(true);
    expect(synthObj.tris.some((t) => t.tag === "jaw")).toBe(true);
    expect(synthObj.lines.some((l) => l.tag === "finger-4-3")).toBe(true);

    const coreRig = evaluatePresenceRig({ form: "CORE", timeMs: 1200 });
    const coreObj = buildPresenceMeshObject({ rig: coreRig, art, tier: "CORE", timeMs: 1200 });
    expect(coreObj.kind).toBe("presence-core");
    expect(coreObj.lines.some((l) => l.tag === "core-ring-2")).toBe(true);
  });

  it("parseExternalHumanModel ładuje modele STL oraz glTF/VRM dostarczone przez użytkownika", () => {
    const sampleStl = [
      "solid demo",
      "facet normal 0 0 1",
      "  outer loop",
      "    vertex 0 0 0",
      "    vertex 10 0 0",
      "    vertex 0 10 5",
      "  endloop",
      "endfacet",
      "endsolid demo",
    ].join("\n");
    const stlRes = parseExternalHumanModel({ filename: "avatar.stl", content: sampleStl });
    expect(stlRes.ok).toBe(true);
    expect(stlRes.sourceFormat).toBe("stl");
    expect(stlRes.tris.length).toBe(1);

    const vrmRes = parseExternalHumanModel({
      filename: "hero.vrm",
      content: JSON.stringify({ asset: { version: "2.0" }, nodes: [{ name: "Root" }], extensions: { VRM: {} } }),
    });
    expect(vrmRes.ok).toBe(true);
    expect(vrmRes.sourceFormat).toBe("vrm");
  });

  it("CinematicMotionEngine oraz renderAetherFrame generują deterministyczną klatkę bez błędów", () => {
    const camEng = new CinematicMotionEngine();
    camEng.setPreset("holoHandFocus", { x: 0.25, y: 1.05, z: 0.35 });
    const cam = camEng.step(120, false);

    const fakeOps: string[] = [];
    const mockCtx = {
      createLinearGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => fakeOps.push("fillRect"),
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      arc: () => {},
      fill: () => fakeOps.push("fill"),
      stroke: () => fakeOps.push("stroke"),
      save: () => {},
      restore: () => {},
      setLineDash: () => {},
      fillText: () => {},
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      font: "",
    } as unknown as CanvasRenderingContext2D;

    const art = getArtDirection("ASTRAL_BRONZE_OBSIDIAN");
    const rig = evaluatePresenceRig({ form: "SYNTH", timeMs: 500 });
    const obj = buildPresenceMeshObject({ rig, art, tier: "BALANCED", timeMs: 500 });
    const res = renderAetherFrame({
      ctx: mockCtx,
      width: 800,
      height: 500,
      art,
      budget: QUALITY_BUDGETS.BALANCED,
      camera: cam,
      objects: [obj],
      pointerLine: { from: rig.RightHandHoloAnchor, toScreen: { x: 600, y: 220 }, label: "Cel" },
      timeMs: 500,
    });
    expect(res.drawnTriangles).toBeGreaterThan(20);
    expect(res.drawnLines).toBeGreaterThan(10);
  });
});
