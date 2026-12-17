import { describe, expect, it } from "vitest";
import { getArtDirection } from "../../src/lib/aether/artDirection";
import {
  buildParametricModel,
  buildStlEnclosureSpatialObject,
  PARAMETRIC_MODEL_CATALOG,
} from "../../src/lib/aether/spatialModels";
import {
  buildRealityBridgePackage,
  createPwmDemoGraph,
  validateTechnicalSceneGraph,
} from "../../src/lib/aether/technicalSceneGraph";

describe("AETHER Etap A3 — Modele Parametryczne, STL z P5, TSG Validator & Reality Bridge", () => {
  it("generuje wszystkie 13 parametrycznych modeli technicznych oraz obudowę STL z P5", () => {
    const art = getArtDirection("ASTRAL_BRONZE_OBSIDIAN");
    expect(PARAMETRIC_MODEL_CATALOG.length).toBe(13);

    for (const kind of PARAMETRIC_MODEL_CATALOG) {
      const obj = buildParametricModel({
        id: `test-${kind}`,
        kind,
        position: { x: 0, y: 1, z: 0 },
        exploded: 0.6,
        timeMs: 900,
        art,
      });
      expect(obj.tris.length).toBeGreaterThan(0);
    }

    const mosfet = buildParametricModel({ id: "q1", kind: "MOSFET", position: { x: 0, y: 1, z: 0 }, art });
    expect(mosfet.pins?.map((p) => p.id)).toEqual(["G", "D", "S"]);

    const motor = buildParametricModel({ id: "m1", kind: "DC_Motor", position: { x: 0, y: 1, z: 0 }, exploded: 0.8, art });
    expect(motor.parts?.length).toBe(3);
    expect(motor.lines.some((l) => l.tag === "b-field")).toBe(true);

    const stlObj = buildStlEnclosureSpatialObject({
      id: "enc-1",
      spec: { name: "PWM-Box", pcbWidthMm: 60, pcbDepthMm: 40, pcbHeightMm: 20, includeLid: true },
      position: { x: 0.25, y: 1.0, z: 0.35 },
      art,
    });
    expect(stlObj.isWatertight).toBe(true);
    expect(stlObj.object.tris.length).toBeGreaterThan(20);
  });

  it("walidator TSG akceptuje poprawny PWM, wykrywa wadliwy MOSFET/flyback, obsługuje UNKNOWN oraz układy z RC snubberem", () => {
    const validRes = validateTechnicalSceneGraph(createPwmDemoGraph("valid"));
    expect(validRes.status).toBe("VALID");
    expect(validRes.canBuild).toBe(true);

    const faultyRes = validateTechnicalSceneGraph(createPwmDemoGraph("faulty"));
    expect(faultyRes.status).toBe("INVALID");
    expect(faultyRes.canBuild).toBe(false);
    expect(faultyRes.issues.some((i) => i.code === "FLOATING_MOSFET_GATE")).toBe(true);
    expect(faultyRes.issues.some((i) => i.code === "MISSING_SURGE_PROTECTION")).toBe(true);

    // Brak parametrów katalogowych -> UNKNOWN (zakaz wymyślania)
    const missingSpecGraph = createPwmDemoGraph("valid");
    missingSpecGraph.nodes = missingSpecGraph.nodes.map((n) =>
      n.kind === "MOSFET" ? { ...n, specs: undefined } : n,
    );
    const unknownRes = validateTechnicalSceneGraph(missingSpecGraph);
    expect(unknownRes.status).toBe("UNKNOWN");

    // Alternatywne tłumienie przepięć (RC Snubber + układ izolowany) -> przechodzi bez fałszywego błędu
    const altGraph = createPwmDemoGraph("valid");
    altGraph.nodes = altGraph.nodes.map((n) =>
      n.kind === "DIODE"
        ? { ...n, kind: "RC_SNUBBER", label: "RC Snubber 100R+100nF" }
        : n.kind === "MOTOR_DC"
          ? { ...n, hasGalvanicIsolation: true }
          : n,
    );
    expect(validateTechnicalSceneGraph(altGraph).status).toBe("VALID");
  });

  it("Reality Bridge („Zróbmy to”) deterministycznie tworzy BOM, Netlistę, punkty testowe i blokuje MissionControl dla INVALID", () => {
    const pkgValid = buildRealityBridgePackage(createPwmDemoGraph("valid"));
    expect(pkgValid.deterministic).toBe(true);
    expect(pkgValid.bom.length).toBeGreaterThanOrEqual(5);
    expect(pkgValid.wiringNetlist.length).toBeGreaterThanOrEqual(6);
    expect(pkgValid.testPoints.some((tp) => tp.id === "TP2_GATE")).toBe(true);
    expect(pkgValid.canSubmitToMissionControl).toBe(true);
    expect(pkgValid.missionControlDraft.status).toBe("READY_FOR_REVIEW");

    const pkgFaulty = buildRealityBridgePackage(createPwmDemoGraph("faulty"));
    expect(pkgFaulty.canSubmitToMissionControl).toBe(false);
    expect(pkgFaulty.missionControlDraft.status).toBe("BLOCKED_BY_TSG");
  });
});
