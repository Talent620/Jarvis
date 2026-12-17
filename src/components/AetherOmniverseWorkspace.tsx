/**
 * JARVIS AETHER OMNIVERSE — Przestrzenne Środowisko Pracy (Etap A5).
 *
 * Jedno spójne środowisko osadzone w istniejącym WorkspaceLayout (moduleId="aether") i Modal.ows-hosted:
 *  - Lewy panel: 7 Światów AETHER + pasek 7 obowiązkowych scenariuszy demonstracyjnych DEMO A–G,
 *  - Środek: Dwutorowy AETHER Spatial Canvas (WebGL2 + Analytical Z-Buffer Mesh Engine),
 *            przełącznik form SYNTH / HUMAN (+ import STL/glTF/VRM) / CORE, 3 warianty Art Direction,
 *            telemetria rzeczywistego FPS/frameTime/Auto-LOD oraz tryby Accessibility (Reduced Motion / Text-First),
 *  - Prawy panel: AetherDesktopCompanion (7 trybów + Universal Finger Pointer + wyłącznik jednym kliknięciem),
 *                 Gesture DNA & Ritual Engine (kompozycja, spowolnienie, zapis za zgodą do World Brain),
 *                 Technical Scene Graph (MOSFET G/D/S, wykrycie wadliwego PWM) & Reality Bridge („Zróbmy to”),
 *  - Dolny panel: Kroki demonstracji, netlista / BOM oraz diagnostyka sprzętowa.
 * 100% ES2019 safe.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Cpu,
  Crosshair,
  Eye,
  Hand,
  Layers,
  Play,
  PowerOff,
  Save,
  ShieldAlert,
  Sparkles,
  Volume2,
  Wrench,
} from "lucide-react";
import Modal from "./Modal";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import AetherLivingAvatar from "./AetherLivingAvatar";
import { ART_DIRECTIONS, evaluateArtDirections, getArtDirection } from "../lib/aether/artDirection";
import {
  BUILTIN_GESTURES,
  BUILTIN_RITUALS,
  combineGestures,
  exportGestureJson,
  parseGestureAndRitualCommand,
  sampleGestureAt,
  scaleGestureSpeed,
} from "../lib/aether/gestureDna";
import { AutoLodController, detectAetherHardwareCapabilities } from "../lib/aether/performanceEngine";
import { buildPolishLipSyncTimeline, sampleVisemeAt } from "../lib/aether/polishLipSync";
import {
  buildPresenceMeshObject,
  evaluatePresenceRig,
  parseExternalHumanModel,
} from "../lib/aether/presenceEngine";
import { AETHER_WORLDS, planSemanticScene } from "../lib/aether/sceneDirector";
import { buildParametricModel, buildStlEnclosureSpatialObject } from "../lib/aether/spatialModels";
import {
  CinematicMotionEngine,
  createWebGlBackdropProbe,
  GeometryCache,
  renderAetherFrame,
} from "../lib/aether/spatialRenderer";
import { buildRealityBridgePackage, createPwmDemoGraph } from "../lib/aether/technicalSceneGraph";
import type {
  AetherWorldId,
  ArtDirectionId,
  CompanionPresenceMode,
  GestureDefinition,
  LocatedElementTarget,
  PresenceForm,
  QualityTier,
  RealityBridgePackage,
  SceneBlueprint,
  SpatialMeshObject,
  Tri3D,
  Line3D,
} from "../lib/aether/types";
import { listAutonomousTasks } from "../lib/autonomousTasks";
import { omniInvoke } from "../lib/omni/omniClient";
import { store } from "../lib/store";
import { usePersistentState } from "../lib/workspaceState";

interface CompanionBridge {
  aetherCompanion?: {
    status: () => Promise<Record<string, unknown>>;
    setMode: (mode: CompanionPresenceMode, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
    locateAndPoint: (query: string, opts?: Record<string, unknown>) => Promise<LocatedElementTarget & { blocked?: boolean }>;
    clearPointer: () => Promise<Record<string, unknown>>;
    disableAll: () => Promise<Record<string, unknown>>;
    enableAll: () => Promise<Record<string, unknown>>;
  };
}

function getCompanionBridge() {
  if (typeof window === "undefined") return null;
  return (window as unknown as { jarvisDesktop?: CompanionBridge }).jarvisDesktop?.aetherCompanion || null;
}

const WORLD_LIST = Object.values(AETHER_WORLDS);
const ART_LIST = Object.values(ART_DIRECTIONS);
const COMPANION_MODES: CompanionPresenceMode[] = [
  "DOCKED",
  "FOLLOW_ACTIVE_WINDOW",
  "FOLLOW_TARGET",
  "FLOATING",
  "MINIMAL",
  "HIDDEN",
  "FOCUS",
];

export default function AetherOmniverseWorkspace({ onClose }: { onClose: () => void }) {
  const hw = useMemo(() => detectAetherHardwareCapabilities(), []);
  const artEval = useMemo(() => evaluateArtDirections(hw), [hw]);
  const lodCtrlRef = useRef<AutoLodController | null>(null);
  if (!lodCtrlRef.current) {
    lodCtrlRef.current = new AutoLodController(hw.recommendedTier);
  }
  const camEngineRef = useRef<CinematicMotionEngine | null>(null);
  if (!camEngineRef.current) {
    camEngineRef.current = new CinematicMotionEngine();
  }
  const geomCacheRef = useRef<GeometryCache | null>(null);
  if (!geomCacheRef.current) {
    geomCacheRef.current = new GeometryCache();
  }

  const [activeWorld, setActiveWorld] = usePersistentState<AetherWorldId>("aether", "world", "THE_PRESENCE_CHAMBER");
  const [form, setForm] = usePersistentState<PresenceForm>("aether", "form", "SYNTH");
  const [artId, setArtId] = usePersistentState<ArtDirectionId>("aether", "artId", artEval.winner);
  const [reducedMotion, setReducedMotion] = usePersistentState<boolean>("aether", "reducedMotion", hw.prefersReducedMotion);
  const [textFirstMode, setTextFirstMode] = usePersistentState<boolean>("aether", "textFirstMode", false);
  const [stageView, setStageView] = useState<"canvas3d" | "livingHd">("canvas3d");

  const [qualityMetrics, setQualityMetrics] = useState(() => lodCtrlRef.current!.getMetrics());
  const [webglStatus, setWebglStatus] = useState<"probing" | "webgl2" | "canvas2d">("probing");
  const [blueprint, setBlueprint] = useState<SceneBlueprint>(() =>
    planSemanticScene("Komora Obecności SYNTH", {
      activeTasksCount: (store.data.tasks || []).filter((t) => !t.done).length,
      openTasksTitles: (store.data.tasks || []).filter((t) => !t.done).map((t) => t.title),
      memoryFactsCount: (store.data.memory || []).length,
      shadowCapabilitiesCount: 0,
      backlogCount: 0,
      freeProvidersReady: 1,
      recommendedTier: hw.recommendedTier,
    }),
  );

  // Stan mowy i polskiego lip-syncu
  const [speechText, setSpeechText] = useState("Witaj. Jestem JARVIS AETHER i jestem gotowy do pracy.");
  const [speakingActive, setSpeakingActive] = useState(false);
  const speechStartRef = useRef<number>(0);
  const lipTimeline = useMemo(() => buildPolishLipSyncTimeline({ text: speechText }), [speechText]);

  // Stan Gesture DNA & Rituals
  const [activeGesture, setActiveGesture] = useState<GestureDefinition>(BUILTIN_GESTURES.WAVE);
  const [gestureRunning, setGestureRunning] = useState(false);
  const gestureStartRef = useRef<number>(0);
  const [gestureCmdText, setGestureCmdText] = useState("");
  const [ownerConsentSave, setOwnerConsentSave] = useState(false);
  const [savedPrefsNotice, setSavedPrefsNotice] = useState("");

  // Stan HUMAN external mesh + STL P5 + Holo Hands
  const [customHumanMesh, setCustomHumanMesh] = useState<{ tris: Tri3D[]; lines: Line3D[]; label: string } | null>(null);
  const [explodedProgress, setExplodedProgress] = useState<number>(0.45);
  const [selectedPin, setSelectedPin] = useState<string>("G");
  const [tsgVariant, setTsgVariant] = useState<"valid" | "faulty">("valid");
  const [realityBridgePkg, setRealityBridgePkg] = useState<RealityBridgePackage | null>(null);
  const [stlInfo, setStlInfo] = useState<string>("");

  // Stan Desktop Companion & Element Locator
  const [companionMode, setCompanionMode] = useState<CompanionPresenceMode>("DOCKED");
  const [companionEnabled, setCompanionEnabled] = useState<boolean>(true);
  const [locateQuery, setLocateQuery] = useState<string>("Pokaż palcem link Dokumentacja");
  const [optInVisionOcr, setOptInVisionOcr] = useState<boolean>(false);
  const [locateResult, setLocateResult] = useState<LocatedElementTarget | null>(null);

  const [demoLog, setDemoLog] = useState<string[]>([
    "AETHER Omniverse zainicjowany — wykryto: " + hw.rendererName + " (profil startowy: " + hw.recommendedTier + ").",
  ]);
  const [promptInput, setPromptInput] = useState("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglProbeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const zoomDistanceTextRef = useRef<string>("1.0x");

  const appendLog = useCallback((msg: string) => {
    setDemoLog((prev) => [msg, ...prev].slice(0, 14));
  }, []);

  // Reakcja na WebGL context lost / restored
  useEffect(() => {
    const probeCanvas = webglProbeCanvasRef.current;
    const probe = createWebGlBackdropProbe(
      probeCanvas,
      () => {
        lodCtrlRef.current?.onContextLost();
        setForm("CORE");
        setQualityMetrics(lodCtrlRef.current!.getMetrics());
        appendLog("WEBGL_CONTEXT_LOST -> bezpieczne przejście do trybu CORE.");
      },
      () => {
        lodCtrlRef.current?.onContextRestored();
        setForm("SYNTH");
        setQualityMetrics(lodCtrlRef.current!.getMetrics());
        appendLog("WEBGL_CONTEXT_RESTORED -> płynny powrót do postaci SYNTH.");
      },
    );
    setWebglStatus(probe.webglSupported ? "webgl2" : "canvas2d");
    return () => {
      probe.dispose();
    };
  }, [appendLog, setForm]);

  // Budowanie aktualnego zbioru obiektów 3D sceny
  const buildSceneObjects = useCallback(
    (nowMs: number, artSpec: ReturnType<typeof getArtDirection>, tier: QualityTier): { objects: SpatialMeshObject[]; pointTarget: { x: number; y: number; z: number } | null } => {
      // 1. Próbkowanie mowy PL (zegar audio)
      let jawOpen = 0.03;
      let lipRound = 0;
      let lipWide = 0.15;
      let activeViseme = "SIL" as ReturnType<typeof sampleVisemeAt>["viseme"];
      if (speakingActive) {
        const elapsedSpeech = nowMs - speechStartRef.current;
        if (elapsedSpeech > lipTimeline.totalDurationMs + 150) {
          setSpeakingActive(false);
        } else {
          const sampled = sampleVisemeAt(lipTimeline, elapsedSpeech);
          jawOpen = sampled.jawOpen;
          lipRound = sampled.lipRound;
          lipWide = sampled.lipWide;
          activeViseme = sampled.viseme;
        }
      }

      // 2. Próbkowanie aktywnego gestu (Gesture DNA)
      let gFrame = null;
      if (gestureRunning) {
        const gElapsed = nowMs - gestureStartRef.current;
        if (gElapsed > activeGesture.durationMs + 150) {
          setGestureRunning(false);
        } else {
          gFrame = sampleGestureAt(activeGesture, gElapsed);
        }
      }

      // 3. Wyliczenie celu wskazania (MOSFET G/D/S lub zlokalizowany element pulpitu)
      let pointTarget: { x: number; y: number; z: number } | null = null;
      if (blueprint.world === "THE_HOLO_WORKSHOP" && blueprint.objects.some((o) => o.modelType === "MOSFET")) {
        const pinOffsetX = selectedPin === "G" ? -0.032 : selectedPin === "S" ? 0.032 : 0;
        pointTarget = { x: 0.48 + pinOffsetX, y: 1.03, z: 0.42 };
      } else if (locateResult?.found) {
        pointTarget = { x: 0.42, y: 1.15, z: 0.46 };
      }

      const rig = evaluatePresenceRig({
        form,
        timeMs: reducedMotion ? 0 : nowMs,
        speaking: speakingActive,
        jawOpen,
        lipRound,
        lipWide,
        activeViseme,
        gazeTarget: pointTarget || { x: 0, y: 1.38, z: 1.8 },
        pointTarget3D: pointTarget,
        leftHandTarget: gFrame?.leftHandTarget || null,
        rightHandTarget: gFrame?.rightHandTarget || null,
        leftCurl: gFrame?.leftCurl,
        rightCurl: gFrame?.rightCurl,
        pointIndexRight: Boolean(pointTarget || gFrame?.pointIndexRight),
        thumbsUpRight: gFrame?.thumbsUpRight,
        headYawOffset: gFrame?.headYaw,
        headPitchOffset: gFrame?.headPitch,
        headRollOffset: gFrame?.headRoll,
        browLift: gFrame?.browLift,
        torsoTwist: gFrame?.torsoTwist,
      });

      const objects: SpatialMeshObject[] = [
        buildPresenceMeshObject({
          rig,
          art: artSpec,
          tier,
          customHumanMesh,
          timeMs: reducedMotion ? 0 : nowMs,
        }),
      ];

      // Modele sceny z Scene Blueprint (umieszczane m.in. na Holo Hands anchors) + GeometryCache
      const gCache = geomCacheRef.current!;
      for (let i = 0; i < blueprint.objects.length; i++) {
        const spec = blueprint.objects[i];
        const useRightAnchor = i === 0 && activeWorld === "THE_HOLO_WORKSHOP";
        const anchorPos = useRightAnchor ? rig.RightHandHoloAnchor : spec.position;
        if (spec.modelType === "STL_ENCLOSURE") {
          const stlKey = `stl:${spec.id}:${artSpec.id}`;
          const cached = gCache.getOrCreate(stlKey, () => {
            const stlObj = buildStlEnclosureSpatialObject({
              id: spec.id,
              spec: { name: "AETHER PWM Box", pcbWidthMm: 68, pcbDepthMm: 46, pcbHeightMm: 22, includeLid: true },
              position: { x: 0, y: 0, z: 0 },
              art: artSpec,
              maxTriangles: 340,
            });
            return { tris: stlObj.object.tris, lines: stlObj.object.lines };
          });
          objects.push({
            id: spec.id,
            label: spec.label || "Obudowa STL",
            kind: "stl-enclosure",
            position: anchorPos,
            rotation: spec.rotation || { x: 0, y: 0, z: 0 },
            scale: spec.scale || 1,
            tris: cached.tris,
            lines: cached.lines,
          });
        } else if (spec.modelType === "DC_Motor") {
          objects.push(
            buildParametricModel({
              id: spec.id,
              kind: spec.modelType,
              label: spec.label,
              position: anchorPos,
              rotation: spec.rotation,
              scale: spec.scale || 1,
              exploded: spec.exploded ? explodedProgress : 0,
              timeMs: reducedMotion ? 0 : nowMs,
              art: artSpec,
            }),
          );
        } else {
          const expQuant = spec.exploded ? Math.round(explodedProgress * 20) / 20 : 0;
          const mKey = `param:${spec.modelType}:${artSpec.id}:${expQuant}`;
          let proto: SpatialMeshObject | null = null;
          const cached = gCache.getOrCreate(mKey, () => {
            proto = buildParametricModel({
              id: spec.id,
              kind: spec.modelType,
              label: spec.label,
              position: { x: 0, y: 0, z: 0 },
              rotation: { x: 0, y: 0, z: 0 },
              scale: 1,
              exploded: expQuant,
              timeMs: 0,
              art: artSpec,
            });
            return { tris: proto.tris, lines: proto.lines };
          });
          objects.push({
            id: spec.id,
            label: spec.label || spec.modelType,
            kind: `parametric-${spec.modelType}`,
            position: anchorPos,
            rotation: spec.rotation || { x: 0, y: 0, z: 0 },
            scale: spec.scale || 1,
            tris: cached.tris,
            lines: cached.lines,
          });
        }
      }

      return { objects, pointTarget };
    },
    [
      speakingActive,
      lipTimeline,
      gestureRunning,
      activeGesture,
      blueprint,
      selectedPin,
      locateResult,
      form,
      reducedMotion,
      customHumanMesh,
      activeWorld,
      explodedProgress,
    ],
  );

  // Główna pętla renderowania (niski narzut CPU/GPU; automatyczny Auto-LOD)
  useEffect(() => {
    if (textFirstMode) return;
    let rafId = 0;
    let active = true;
    let lastDraw = 0;

    const tick = (ts: number) => {
      if (!active) return;
      const canvas = canvasRef.current;
      const lod = lodCtrlRef.current!;
      const budget = lod.getBudget();
      const minInterval = reducedMotion ? 250 : Math.max(22, Math.round(1000 / Math.max(15, budget.targetFps)));

      if (canvas && ts - lastDraw >= minInterval) {
        lastDraw = ts;
        const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
        const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
        const ctx = isJsdom ? null : canvas.getContext("2d");
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const cam = camEngineRef.current!.step(minInterval, reducedMotion);
          const artSpec = getArtDirection(artId);
          const { objects, pointTarget } = buildSceneObjects(ts, artSpec, budget.tier);
          renderAetherFrame({
            ctx,
            width: w,
            height: h,
            art: artSpec,
            budget,
            camera: cam,
            objects,
            pointerLine: pointTarget
              ? {
                  from: objects[0]?.position ? { x: 0.35, y: 1.05, z: 0.32 } : pointTarget,
                  toScreen: { x: Math.round(w * 0.66), y: Math.round(h * 0.44) },
                  label: blueprint.world === "THE_HOLO_WORKSHOP" ? `Pin ${selectedPin}` : locateResult?.label,
                }
              : null,
            timeMs: ts,
          });
        }
        const frameDur = Math.max(1, (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0);
        lod.recordFrameTime(frameDur);
        setQualityMetrics(lod.getMetrics());
      }
      if (!reducedMotion) {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(tick);
    }
    return () => {
      active = false;
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
    };
  }, [textFirstMode, artId, reducedMotion, buildSceneObjects, blueprint.world, selectedPin, locateResult]);

  const switchWorld = useCallback(
    (world: AetherWorldId, customBp?: SceneBlueprint) => {
      setActiveWorld(world);
      const nextBp = customBp || {
        ...blueprint,
        world,
        shouldOpen3D: true,
        mode: "SPATIAL_3D",
        title: AETHER_WORLDS[world].name,
        cameraPreset: AETHER_WORLDS[world].defaultCameraPreset,
      };
      setBlueprint(nextBp);
      camEngineRef.current?.setPreset(nextBp.cameraPreset, nextBp.focusPoint);
      appendLog(`Przejście do świata ${AETHER_WORLDS[world].name} (${world}).`);
    },
    [setActiveWorld, blueprint, appendLog],
  );

  // Obsługa 7 obowiązkowych ścieżek DEMO A–G
  const runDemoScenario = async (demo: "A" | "B" | "C" | "D" | "E" | "F" | "G") => {
    const tasksSnap = store.data.tasks || [];
    const autoSnap = listAutonomousTasks();
    const liveSnap = {
      activeTasksCount: tasksSnap.filter((t) => !t.done).length + autoSnap.length,
      openTasksTitles: tasksSnap.filter((t) => !t.done).map((t) => t.title),
      memoryFactsCount: (store.data.memory || []).length,
      shadowCapabilitiesCount: 0,
      backlogCount: 0,
      freeProvidersReady: 1,
      recommendedTier: qualityMetrics.tier,
    };

    if (demo === "A") {
      setTextFirstMode(false);
      setForm("SYNTH");
      const ritual = BUILTIN_RITUALS[0];
      setActiveGesture(BUILTIN_GESTURES.WAVE);
      setGestureRunning(true);
      gestureStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
      setSpeechText(ritual.spokenLine || "Witaj. Komora AETHER jest gotowa.");
      setSpeakingActive(true);
      speechStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
      switchWorld("THE_PRESENCE_CHAMBER", planSemanticScene("Witaj w komorze AETHER", liveSnap));
      appendLog("DEMO A (First Contact): SYNTH + kontakt wzrokowy + rytuał HELLO + polski lip-sync.");
    } else if (demo === "B") {
      setTextFirstMode(false);
      const bp = planSemanticScene("Pokaż mi, jak działa silnik DC", liveSnap);
      switchWorld("THE_HOLO_WORKSHOP", bp);
      setExplodedProgress(0.8);
      setSpeechText("Oto przekrój silnika DC: stojan, wirnik w polu magnetycznym, komutator oraz szczotki.");
      setSpeakingActive(true);
      speechStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
      appendLog("DEMO B (Spatial Explanation): Model DC_Motor z rozkładem części i animacją wirnika.");
    } else if (demo === "C") {
      const bridge = getCompanionBridge();
      const query = "Pokaż palcem link Dokumentacja";
      setLocateQuery(query);
      if (bridge) {
        const res = await bridge.locateAndPoint(query, { optInVision: optInVisionOcr });
        setLocateResult(res);
        appendLog(`DEMO C (Firefox Companion): ${res.found ? `Wskazano „${res.label}” (${res.source})` : res.reason || "Nie znaleziono"} · clicked=${String(res.clicked)}`);
      } else {
        appendLog("DEMO C: Tryb przeglądarkowy bez mostu Electron — lokalizator pulpitu wymaga aplikacji desktopowej.");
      }
      switchWorld("THE_COMMAND_BRIDGE", planSemanticScene("Pokaż palcem link Dokumentacja", liveSnap));
    } else if (demo === "D") {
      const bridge = getCompanionBridge();
      const query = "Wskaż ten błąd";
      setLocateQuery(query);
      if (bridge) {
        const res = await bridge.locateAndPoint(query, { optInVision: optInVisionOcr });
        setLocateResult(res);
        appendLog(`DEMO D (Universal Locator): ${res.found ? `Wskazano „${res.label}” (Level ${res.level})` : res.reason || "Brak danych"}`);
      } else {
        appendLog("DEMO D (Universal Locator): Ograniczenie środowiska — brak dostępu do AT-SPI2 bez Electron IPC.");
      }
    } else if (demo === "E") {
      setTextFirstMode(false);
      const bp = planSemanticScene("Pokaż regulator PWM z MOSFET G, D i S", liveSnap);
      switchWorld("THE_HOLO_WORKSHOP", bp);
      setTsgVariant("faulty");
      const faultyPkg = buildRealityBridgePackage(createPwmDemoGraph("faulty"));
      setRealityBridgePkg(faultyPkg);
      const stl = buildStlEnclosureSpatialObject({
        id: "pwm-stl",
        spec: { name: "PWM 12V 8A", pcbWidthMm: 68, pcbDepthMm: 46, pcbHeightMm: 22, includeLid: true },
        position: { x: 0.25, y: 1.0, z: 0.35 },
        art: getArtDirection(artId),
      });
      setStlInfo(`${stl.filename} · ${stl.triangleCount} trójkątów · watertight=${String(stl.isWatertight)}`);
      appendLog(`DEMO E (Holo Workshop): Wykryto wadliwy wariant PWM (${faultyPkg.validation.status}: ${faultyPkg.validation.issues.length} problemów).`);
    } else if (demo === "F") {
      const bp = planSemanticScene("Pokaż aktywne zadania i projekty na orbicie", liveSnap);
      switchWorld("THE_ORBIT", bp);
      appendLog(`DEMO F (Mission Orbit): Wizualizacja ${liveSnap.activeTasksCount} rzeczywistych zadań z JARVIS.`);
    } else if (demo === "G") {
      const nextW: AetherWorldId = activeWorld === "THE_CODE_REALM" ? "THE_MEMORY_GALLERY" : "THE_CODE_REALM";
      const bp = planSemanticScene(nextW === "THE_CODE_REALM" ? "Pokaż architekturę kodu Forge" : "Pokaż pamięć World Brain", liveSnap);
      switchWorld(nextW, bp);
      appendLog(`DEMO G (World Transition): Płynne przejście kamery do ${AETHER_WORLDS[nextW].name} bez przeładowania.`);
    }
  };

  const handleRunNaturalPrompt = () => {
    const clean = promptInput.trim();
    if (!clean) return;
    if (/zróbmy\s+to/i.test(clean)) {
      const pkg = buildRealityBridgePackage(createPwmDemoGraph(tsgVariant));
      setRealityBridgePkg(pkg);
      appendLog(`Reality Bridge („Zróbmy to”): BOM=${pkg.bom.length}, Netlista=${pkg.wiringNetlist.length}, Status=${pkg.validation.status}.`);
      setPromptInput("");
      return;
    }
    const gestIntent = parseGestureAndRitualCommand(clean);
    if (gestIntent) {
      if (gestIntent.type === "PLAY_GESTURE") {
        setActiveGesture(BUILTIN_GESTURES[gestIntent.gestureKey]);
        setGestureRunning(true);
        gestureStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
        appendLog(`Odtworzono gest: ${BUILTIN_GESTURES[gestIntent.gestureKey].name}`);
      } else if (gestIntent.type === "SLOWER") {
        const slower = scaleGestureSpeed(activeGesture, 1.45);
        setActiveGesture(slower);
        appendLog(`Spowolniono gest „${slower.name}” -> ${slower.durationMs} ms (v${slower.version}).`);
      } else if (gestIntent.type === "COMBINE_WITH_BOW") {
        const combined = combineGestures(activeGesture, BUILTIN_GESTURES.BOW, `${activeGesture.name} + Ukłon`);
        setActiveGesture(combined);
        appendLog(`Połączono z ukłonem: „${combined.name}” (${combined.durationMs} ms).`);
      }
      setPromptInput("");
      return;
    }

    const bp = planSemanticScene(clean, {
      activeTasksCount: (store.data.tasks || []).filter((t) => !t.done).length,
      openTasksTitles: (store.data.tasks || []).filter((t) => !t.done).map((t) => t.title),
      memoryFactsCount: (store.data.memory || []).length,
      shadowCapabilitiesCount: 0,
      backlogCount: 0,
      freeProvidersReady: 1,
      recommendedTier: qualityMetrics.tier,
    });
    setTextFirstMode(!bp.shouldOpen3D);
    switchWorld(bp.world, bp);
    setPromptInput("");
  };

  const handleSaveToWorldBrain = async () => {
    if (!ownerConsentSave) {
      setSavedPrefsNotice("Zaznacz świadomą zgodę właściciela przed zapisem do World Brain.");
      return;
    }
    const res = await omniInvoke("aether.savePreference", {
      ownerConsent: true,
      artDirection: artId,
      presenceForm: form,
      preferredWorld: activeWorld,
    });
    const gRes = await omniInvoke("aether.saveGesture", {
      ownerConsent: true,
      gesture: activeGesture,
    });
    if (res.ok && gRes.ok) {
      setSavedPrefsNotice(`Zapisano wygląd (${artId}) oraz gest „${activeGesture.name}” w World Brain.`);
    } else {
      setSavedPrefsNotice(res.error || "Most Omni niedostępny — ustawienia zapamiętane lokalnie w WorkspaceState.");
    }
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <p className="ows-pane-section-title">Światy AETHER (7)</p>
        <div style={{ display: "grid", gap: 4 }}>
          {WORLD_LIST.map((w) => (
            <button
              key={w.id}
              type="button"
              className={`ows-list-btn${activeWorld === w.id ? " is-selected" : ""}`}
              onClick={() => {
                setTextFirstMode(false);
                switchWorld(w.id);
              }}
              data-testid={`aether-world-${w.id}`}
            >
              <span>{w.name}</span>
              <span className="ows-badge">{w.accentLabel}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="ows-pane-section-title">Ścieżki DEMO A–G</p>
        <div style={{ display: "grid", gap: 4 }}>
          {(["A", "B", "C", "D", "E", "F", "G"] as const).map((d) => (
            <button
              key={d}
              type="button"
              className="ows-tool-btn"
              style={{ justifyContent: "flex-start" }}
              onClick={() => void runDemoScenario(d)}
              data-testid={`aether-demo-${d}`}
            >
              <Play size={12} />
              <span>
                {d === "A" && "DEMO A · First Contact"}
                {d === "B" && "DEMO B · Silnik DC 3D"}
                {d === "C" && "DEMO C · Firefox Link"}
                {d === "D" && "DEMO D · Edytor Błąd"}
                {d === "E" && "DEMO E · PWM & MOSFET"}
                {d === "F" && "DEMO F · Mission Orbit"}
                {d === "G" && "DEMO G · World Transition"}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="ows-pane-section-title">Desktop Companion &amp; Studio</p>

      {/* Desktop Companion */}
      <div className="ots-surface-work" data-testid="aether-companion-panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <strong style={{ fontSize: 12 }}>Desktop Companion</strong>
          <button
            type="button"
            className="ots-ribbon-btn"
            onClick={() => {
              const bridge = getCompanionBridge();
              if (companionEnabled) {
                setCompanionEnabled(false);
                setCompanionMode("HIDDEN");
                if (bridge) void bridge.disableAll();
                appendLog("Wyłączono wszystkie funkcje Aether Desktop Companion.");
              } else {
                setCompanionEnabled(true);
                setCompanionMode("DOCKED");
                if (bridge) void bridge.enableAll();
              }
            }}
            data-testid="aether-disable-companion-btn"
          >
            <PowerOff size={12} />
            <span>{companionEnabled ? "Wyłącz Companion" : "Włącz Companion"}</span>
          </button>
        </div>

        <select
          aria-label="Tryb Desktop Companion"
          value={companionMode}
          onChange={(e) => {
            const m = e.target.value as CompanionPresenceMode;
            setCompanionMode(m);
            const bridge = getCompanionBridge();
            if (bridge) void bridge.setMode(m, { form });
          }}
          style={{ width: "100%", height: 30, padding: "2px 8px", lineHeight: "1.2", fontSize: 11.5, marginBottom: 6 }}
        >
          {COMPANION_MODES.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>

        <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
          <input
            type="text"
            value={locateQuery}
            onChange={(e) => setLocateQuery(e.target.value)}
            placeholder="np. Pokaż palcem link Dokumentacja"
            aria-label="Element do wskazania palcem"
            style={{ flex: 1, height: 28, fontSize: 11.5, padding: "0 6px" }}
          />
          <button
            type="button"
            className="ots-ribbon-btn is-active"
            onClick={() => void runDemoScenario("C")}
            data-testid="aether-locate-point-btn"
          >
            <Crosshair size={12} /> Wskaż
          </button>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }} className="muted">
          <input type="checkbox" checked={optInVisionOcr} onChange={(e) => setOptInVisionOcr(e.target.checked)} />
          <span>Opt-In lokalny OCR (RAM, bez dysku i chmury)</span>
        </label>
        {locateResult && (
          <div className="muted ots-tabular" style={{ fontSize: 11, marginTop: 4 }}>
            {locateResult.found
              ? `Cel: ${locateResult.label} (L${locateResult.level} ${locateResult.source}) · clicked=false`
              : locateResult.reason}
          </div>
        )}
      </div>

      {/* TSG & Reality Bridge */}
      <div className="ots-surface-work" data-testid="aether-tsg-panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <strong style={{ fontSize: 12 }}>TSG &amp; Reality Bridge</strong>
          <select
            aria-label="Wariant układu PWM"
            value={tsgVariant}
            onChange={(e) => setTsgVariant(e.target.value as "valid" | "faulty")}
            style={{ height: 26, padding: "1px 6px", lineHeight: "1.2", fontSize: 11 }}
          >
            <option value="valid">Poprawny PWM</option>
            <option value="faulty">Wadliwy PWM</option>
          </select>
        </div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 6 }}>
          {(["G", "D", "S"] as const).map((pin) => (
            <button
              key={pin}
              type="button"
              className={`chip${selectedPin === pin ? " on" : ""}`}
              onClick={() => setSelectedPin(pin)}
              data-testid={`aether-pin-${pin}`}
            >
              Pin {pin}
            </button>
          ))}
          <button
            type="button"
            className="ots-ribbon-btn is-active"
            onClick={() => {
              const pkg = buildRealityBridgePackage(createPwmDemoGraph(tsgVariant));
              setRealityBridgePkg(pkg);
              appendLog(`Reality Bridge („Zróbmy to”): ${pkg.validation.status} · BOM=${pkg.bom.length}`);
            }}
            data-testid="aether-reality-bridge-btn"
          >
            <Wrench size={12} /> Zróbmy to
          </button>
        </div>
        {realityBridgePkg && (
          <div style={{ fontSize: 11 }} className="ots-tabular">
            <div>Status TSG: <strong>{realityBridgePkg.validation.status}</strong> · Mission Control: {realityBridgePkg.canSubmitToMissionControl ? "READY" : "BLOCKED"}</div>
            <div>BOM: {realityBridgePkg.bom.length} poz. · Netlista: {realityBridgePkg.wiringNetlist.length} połączeń</div>
          </div>
        )}
        {stlInfo && <div className="muted ots-tabular" style={{ fontSize: 10.5, marginTop: 4 }}>STL P5: {stlInfo}</div>}
      </div>

      {/* Gesture DNA & World Brain */}
      <div className="ots-surface-work" data-testid="aether-gesture-panel">
        <strong style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Gesture DNA ({activeGesture.name})</strong>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 6 }}>
          <button
            type="button"
            className="chip"
            onClick={() => {
              const slower = scaleGestureSpeed(activeGesture, 1.35);
              setActiveGesture(slower);
              setGestureRunning(true);
              gestureStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
            }}
          >
            Wolniej ({activeGesture.durationMs} ms)
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => {
              const combo = combineGestures(activeGesture, BUILTIN_GESTURES.BOW, `${activeGesture.name} + Ukłon`);
              setActiveGesture(combo);
            }}
          >
            + Ukłon
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => appendLog(`Eksport Gesture JSON (${exportGestureJson(activeGesture).length} B).`)}
          >
            Eksport JSON
          </button>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, marginBottom: 6 }}>
          <input type="checkbox" checked={ownerConsentSave} onChange={(e) => setOwnerConsentSave(e.target.checked)} />
          <span>Świadoma zgoda na zapis w World Brain</span>
        </label>
        <button
          type="button"
          className="ots-ribbon-btn"
          onClick={() => void handleSaveToWorldBrain()}
          data-testid="aether-save-worldbrain-btn"
        >
          <Save size={12} /> Zapamiętaj styl i gest
        </button>
        {savedPrefsNotice && <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{savedPrefsNotice}</div>}

        <input
          type="text"
          value={gestureCmdText}
          onChange={(e) => setGestureCmdText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && gestureCmdText.trim()) {
              setPromptInput(gestureCmdText);
              setGestureCmdText("");
            }
          }}
          placeholder="Polecenie gestu np. Zrób go wolniej…"
          aria-label="Polecenie Gesture DNA"
          style={{ width: "100%", height: 26, fontSize: 11, marginTop: 6, padding: "0 6px" }}
        />
      </div>
    </div>
  );

  const bottomDrawer = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 }}>
      <div>
        <strong style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Kroki demonstracji &amp; Scene Blueprint ({blueprint.mode})</strong>
        <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5 }}>
          {blueprint.demoSteps.map((s, idx) => (
            <li key={`step-${idx}`}>{s}</li>
          ))}
        </ul>
      </div>
      <div>
        <strong style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Dziennik zdarzeń AETHER &amp; Wydajność</strong>
        <div style={{ fontSize: 11, maxHeight: 110, overflowY: "auto" }} className="ots-tabular">
          {demoLog.map((line, i) => (
            <div key={`log-${i}`}>• {line}</div>
          ))}
        </div>
      </div>
    </div>
  );

  const toolbar = (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <span className="ots-pill is-cyan ots-tabular" data-testid="aether-perf-badge">
        {qualityMetrics.tier} · {qualityMetrics.avgFrameMs} ms ({qualityMetrics.estimatedFps} FPS) · {webglStatus}
      </span>
      <select
        aria-label="Forma obecności"
        value={form}
        onChange={(e) => setForm(e.target.value as PresenceForm)}
        style={{ height: 30, padding: "2px 8px", lineHeight: "1.2", fontSize: 11.5 }}
        data-testid="aether-form-select"
      >
        <option value="SYNTH">SYNTH (Autorska)</option>
        <option value="CORE">CORE (Astrolabium)</option>
        <option value="HUMAN">HUMAN (Zewnętrzny STL/glTF)</option>
      </select>
      <select
        aria-label="Kierunek artystyczny"
        value={artId}
        onChange={(e) => setArtId(e.target.value as ArtDirectionId)}
        style={{ height: 30, padding: "2px 8px", lineHeight: "1.2", fontSize: 11.5 }}
      >
        {ART_LIST.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
      <button
        type="button"
        className={`ots-ribbon-btn${stageView === "livingHd" ? " is-active" : ""}`}
        onClick={() => setStageView(stageView === "livingHd" ? "canvas3d" : "livingHd")}
      >
        {stageView === "livingHd" ? "🧊 Scena 3D" : "✨ Portret HD"}
      </button>
      <button
        type="button"
        className={`ots-ribbon-btn${reducedMotion ? " is-active" : ""}`}
        onClick={() => setReducedMotion(!reducedMotion)}
      >
        Reduced Motion
      </button>
      <button
        type="button"
        className={`ots-ribbon-btn${textFirstMode ? " is-active" : ""}`}
        onClick={() => setTextFirstMode(!textFirstMode)}
      >
        Tryb Tekstowy
      </button>
    </div>
  );

  return (
    <Modal
      ariaLabel="JARVIS AETHER OMNIVERSE — Przestrzenna obecność i światy 3D"
      className="panel-xl ows-hosted"
      onClose={onClose}
    >
      <WorkspaceLayout
        moduleId="aether"
        title="JARVIS AETHER Omniverse"
        subtitle={`${AETHER_WORLDS[activeWorld].name} · ${form} · 0.00 PLN`}
        breadcrumbs={["JARVIS", "Pulpit & Forge", "AETHER Omniverse"]}
        saveStatus="saved"
        leftLabel="Światy & Demo"
        rightLabel="Companion & TSG"
        bottomLabel="Kroki & Telemetria"
        defaultPanes={{ left: 245, right: 310, bottom: 155 }}
        toolbar={toolbar}
        left={leftPane}
        right={rightPane}
        bottom={bottomDrawer}
        onClose={onClose}
      >
        <div style={{ display: "grid", gap: 10 }} data-testid="aether-main-stage">
          <canvas ref={webglProbeCanvasRef} width={16} height={16} hidden aria-hidden="true" />

          {/* Pasek naturalnego sterowania AETHER */}
          <div className="ots-surface-card" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="text"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleRunNaturalPrompt();
              }}
              placeholder="Powiedz lub wpisz: „Pokaż mi, jak działa silnik DC”, „Pomachaj”, „Zróbmy to”…"
              aria-label="Polecenie AETHER"
              style={{ flex: "1 1 280px", height: 34, padding: "0 10px", borderRadius: 7, background: "#090B0F", color: "#e6edf7", border: "1px solid rgba(255,255,255,0.14)" }}
              data-testid="aether-prompt-input"
            />
            <button type="button" className="ots-ribbon-btn is-active" onClick={handleRunNaturalPrompt} data-testid="aether-prompt-run">
              <Sparkles size={13} /> Wykonaj w AETHER
            </button>
            <button
              type="button"
              className="ots-ribbon-btn"
              onClick={() => {
                setSpeakingActive(true);
                speechStartRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
                appendLog(`Polski lip-sync (${lipTimeline.events.length} wizemów): „${speechText}”`);
              }}
              data-testid="aether-speak-test-btn"
            >
              <Volume2 size={13} /> Test Lip-Sync PL
            </button>
            {form === "HUMAN" && (
              <label className="ots-ribbon-btn" style={{ cursor: "pointer" }}>
                <Box size={13} />
                <span>Import STL/glTF</span>
                <input
                  type="file"
                  accept=".stl,.gltf,.glb,.vrm"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    void f.text().then((txt) => {
                      const parsed = parseExternalHumanModel({ filename: f.name, content: txt });
                      if (parsed.ok) {
                        setCustomHumanMesh({ tris: parsed.tris, lines: parsed.lines, label: parsed.label });
                        appendLog(`Załadowano model HUMAN: ${parsed.label}`);
                      } else {
                        appendLog(`Błąd importu modelu HUMAN: ${parsed.error}`);
                      }
                    });
                  }}
                />
              </label>
            )}
          </div>

          {stageView === "livingHd" && !textFirstMode ? (
            <div className="ots-surface-card" style={{ padding: 14, textAlign: "center" }}>
              <AetherLivingAvatar
                state={speakingActive ? "speaking" : "idle"}
                speechText={speechText}
                label={speakingActive ? `Mówię (${lipTimeline.events.length} wizemów PL)…` : "Pionierska Postać AETHER HD — gotowa"}
              />
            </div>
          ) : textFirstMode ? (
            <div className="ots-surface-card" data-testid="aether-text-first-view">
              <div className="ots-zone-kicker">TRYB TEKSTOWY (3D WSTRZYMANE DLA WYDAJNOŚCI / CZYTELNOŚCI)</div>
              <h3 style={{ margin: "6px 0" }}>{blueprint.title}</h3>
              <p className="muted" style={{ fontSize: 13 }}>
                {hw.rendererName} · {hw.hardwareConcurrency} wątków CPU · VRAM estymacja (nie dokładna): {hw.vramEstimateMb ? `${hw.vramEstimateMb} MB` : "nieznana"}.
              </p>
              <button type="button" className="ots-ribbon-btn is-active" onClick={() => setTextFirstMode(false)}>
                <Eye size={13} /> Przywróć scenę 3D
              </button>
            </div>
          ) : (
            <div className="ots-surface-card" style={{ padding: 8, position: "relative" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700 }}>
                  <Layers size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                  {blueprint.title}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11 }} className="muted">
                  <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <Cpu size={12} /> Rozstrzał modelu:
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(explodedProgress * 100)}
                      onChange={(e) => setExplodedProgress(Number(e.target.value) / 100)}
                    />
                  </label>
                  <span className="ots-tabular">Zoom: {zoomDistanceTextRef.current}</span>
                </div>
              </div>

              <canvas
                ref={canvasRef}
                width={960}
                height={470}
                data-testid="aether-spatial-canvas"
                style={{ width: "100%", height: "auto", maxHeight: "54vh", borderRadius: 8, display: "block", cursor: "grab" }}
                onMouseDown={(e) => {
                  dragRef.current = { active: true, x: e.clientX, y: e.clientY };
                }}
                onMouseMove={(e) => {
                  if (!dragRef.current.active) return;
                  const dx = e.clientX - dragRef.current.x;
                  const dy = e.clientY - dragRef.current.y;
                  dragRef.current = { active: true, x: e.clientX, y: e.clientY };
                  camEngineRef.current?.orbitBy(dx * 0.008, dy * 0.006);
                }}
                onMouseUp={() => { dragRef.current.active = false; }}
                onMouseLeave={() => { dragRef.current.active = false; }}
                onWheel={(e) => {
                  e.preventDefault();
                  camEngineRef.current?.zoomBy(e.deltaY > 0 ? 0.25 : -0.25);
                  const d = camEngineRef.current?.getCamera().distance || 3.5;
                  zoomDistanceTextRef.current = `${(3.5 / d).toFixed(1)}x`;
                }}
              />
            </div>
          )}

          {realityBridgePkg && realityBridgePkg.validation.issues.length > 0 && (
            <div className="ots-surface-work" style={{ fontSize: 12 }} data-testid="aether-reality-issues">
              <div style={{ fontWeight: 700, color: "#fca5a5", marginBottom: 4 }}>
                <ShieldAlert size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                Diagnostyka Technical Scene Graph ({realityBridgePkg.validation.status})
              </div>
              {realityBridgePkg.validation.issues.map((iss, idx) => (
                <div key={`iss-${idx}`}>• <code>[{iss.code}]</code> {iss.message}</div>
              ))}
            </div>
          )}

          <div className="ots-surface-work" style={{ fontSize: 11.5, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
            <span>
              <Hand size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
              Sprzęt: <code>{hw.rendererName}</code> · {hw.hardwareConcurrency} wątków · VRAM estymacja: {hw.vramEstimateMb ? `${hw.vramEstimateMb} MB` : "niedostępna"} (estymacja: {String(hw.vramIsEstimate)})
            </span>
            <span className="ots-tabular muted">GeometryCache: {geomCacheRef.current.size()}</span>
          </div>
        </div>
      </WorkspaceLayout>
    </Modal>
  );
}
