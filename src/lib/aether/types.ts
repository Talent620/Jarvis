/**
 * JARVIS AETHER OMNIVERSE — Zamrożone kontrakty TypeScript (Etap A0).
 * Wspólna warstwa typów dla renderera 3D, AetherPresenceEngine, Scene Director,
 * polskiego lip-syncu, Gesture DNA, Technical Scene Graph, Reality Bridge i Desktop Companion.
 * 100% ES2019 safe — wyłącznie składnia kompatybilna z Chrome 79 / Samsung S9.
 */

export type ArtDirectionId =
  | "ASTRAL_BRONZE_OBSIDIAN"
  | "CELESTIAL_QUARTZ"
  | "ABYSSAL_BIOLUM";

export type PresenceForm = "SYNTH" | "HUMAN" | "CORE";

export type QualityTier = "ULTRA" | "HIGH" | "BALANCED" | "PERFORMANCE" | "CORE";

export type AetherWorldId =
  | "THE_PRESENCE_CHAMBER"
  | "THE_HOLO_WORKSHOP"
  | "THE_ORBIT"
  | "THE_OBSERVATORY"
  | "THE_COMMAND_BRIDGE"
  | "THE_CODE_REALM"
  | "THE_MEMORY_GALLERY";

export type CompanionPresenceMode =
  | "DOCKED"
  | "FOLLOW_ACTIVE_WINDOW"
  | "FOLLOW_TARGET"
  | "FLOATING"
  | "MINIMAL"
  | "HIDDEN"
  | "FOCUS";

export type CoordinateSpace =
  | "dom"
  | "viewport"
  | "browser_window"
  | "desktop_physical"
  | "display_dip"
  | "overlay_local"
  | "scene_3d";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface Tri3D {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  color: string;
  metallic?: number;
  emissive?: number;
  tag?: string;
}

export interface Line3D {
  a: Vec3;
  b: Vec3;
  color: string;
  width?: number;
  alpha?: number;
  tag?: string;
}

export interface SpatialMeshObject {
  id: string;
  label: string;
  kind: string;
  position: Vec3;
  rotation: Vec3;
  scale: number;
  tris: Tri3D[];
  lines: Line3D[];
  pins?: Array<{ id: string; label: string; localPos: Vec3; role?: string }>;
  parts?: Array<{ id: string; label: string; explodeOffset: Vec3; color?: string }>;
}

export interface ArtDirectionSpec {
  id: ArtDirectionId;
  name: string;
  tagline: string;
  bgTop: string;
  bgBottom: string;
  obsidianSurface: string;
  metalPrimary: string;
  metalSecondary: string;
  fresnelRim: string;
  holoAccent: string;
  holoSecondary: string;
  keyLightDir: Vec3;
  fillLightDir: Vec3;
  fogDensity: number;
  gridColor: string;
  typographyStyle: string;
  gpuCostScore: number;
  clarityScore: number;
  originalityScore: number;
  rationale: string;
}

export interface HardwareCapabilitiesSnapshot {
  rendererKind: "webgpu" | "webgl2" | "canvas2d" | "headless";
  vendor: string;
  rendererName: string;
  isSoftwareRenderer: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  vramEstimateMb: number | null;
  vramIsEstimate: true;
  prefersReducedMotion: boolean;
  recommendedTier: QualityTier;
}

export interface QualityBudget {
  tier: QualityTier;
  maxTriangles: number;
  arcSegments: number;
  enableRimLight: boolean;
  enableParticles: boolean;
  targetFps: number;
  label: string;
}

export interface FingerJointAngles {
  proximal: number;
  middle: number;
  distal: number;
}

export interface HandPose {
  wristPos: Vec3;
  wristRot: Vec3;
  /** 5 palców: kciuk (0), wskazujący (1), środkowy (2), serdeczny (3), mały (4) */
  fingers: [
    FingerJointAngles,
    FingerJointAngles,
    FingerJointAngles,
    FingerJointAngles,
    FingerJointAngles,
  ];
  holoAnchor: Vec3;
}

export interface IkArmPose {
  side: "left" | "right";
  shoulderPos: Vec3;
  elbowPos: Vec3;
  wristPos: Vec3;
  fingerTipPos: Vec3;
  upperArmLen: number;
  forearmLen: number;
  reachable: boolean;
  clampedDistance: number;
}

export type PolishVisemeId =
  | "SIL"
  | "AA"
  | "EE"
  | "OO_UU"
  | "NASAL_ON"
  | "NASAL_EN"
  | "BILABIAL_MBP"
  | "LABIODENTAL_FW"
  | "ALVEOLAR_SZCZ"
  | "DENTAL_TDN"
  | "PALATAL_SCZ"
  | "VELAR_KGCH";

export interface VisemeEvent {
  viseme: PolishVisemeId;
  phoneme: string;
  startMs: number;
  endMs: number;
  jawOpen: number;
  lipRound: number;
  lipWide: number;
}

export interface SynthRigState {
  form: PresenceForm;
  breathPhase: number;
  blinkAmount: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  gazeTarget: Vec3;
  browLift: number;
  jawOpen: number;
  lipRound: number;
  lipWide: number;
  activeViseme: PolishVisemeId;
  torsoTwist: number;
  leftArm: IkArmPose;
  rightArm: IkArmPose;
  leftHand: HandPose;
  rightHand: HandPose;
  /** Kotwice holograficznych obiektów na dłoniach */
  LeftHandHoloAnchor: Vec3;
  RightHandHoloAnchor: Vec3;
  pointerTargetScreen: Vec2 | null;
}

export interface GestureKeyframe {
  atMs: number;
  headYaw?: number;
  headPitch?: number;
  headRoll?: number;
  browLift?: number;
  torsoTwist?: number;
  rightHandTarget?: Vec3;
  leftHandTarget?: Vec3;
  rightCurl?: number;
  leftCurl?: number;
  pointIndexRight?: boolean;
  thumbsUpRight?: boolean;
}

export interface GestureDefinition {
  id: string;
  name: string;
  version: number;
  durationMs: number;
  tags: string[];
  description: string;
  keyframes: GestureKeyframe[];
}

export interface RitualDefinition {
  id: string;
  trigger: "HELLO" | "GOODBYE" | "SUCCESS" | "FOCUS" | "CONFIRMATION" | "DEMONSTRATION" | string;
  gestureIds: string[];
  worldHint?: AetherWorldId;
  spokenLine?: string;
}

export interface SceneObjectSpec {
  id: string;
  modelType: string;
  label: string;
  position: Vec3;
  rotation?: Vec3;
  scale?: number;
  exploded?: boolean;
  highlightPartId?: string;
  highlightPinId?: string;
}

export interface SceneBlueprint {
  id: string;
  world: AetherWorldId;
  shouldOpen3D: boolean;
  mode: "TEXT_FIRST" | "SPATIAL_3D";
  intent: string;
  title: string;
  objects: SceneObjectSpec[];
  cameraPreset: "orbit" | "closeUp" | "followPointer" | "holoHandFocus" | "worldTransition";
  focusPoint: Vec3;
  demoSteps: string[];
  qualityHint: QualityTier;
  dataSources: string[];
  confidence: number;
}

export interface TsgPinSpec {
  id: string;
  name: string;
  role: "power" | "ground" | "gate" | "drain" | "source" | "signal" | "coil" | "contact" | "anode" | "cathode";
  voltageDomain?: number;
  maxVoltageV?: number;
  maxCurrentA?: number;
}

export interface TsgComponentNode {
  id: string;
  kind: "MOSFET" | "NE555" | "DIODE" | "RESISTOR" | "CAPACITOR" | "INDUCTOR" | "MOTOR_DC" | "RELAY" | "PSU" | "HEATSINK" | "OPTOCOUPLER" | "RC_SNUBBER" | "TVS";
  label: string;
  partNumber?: string;
  quantity?: number;
  isInductiveLoad?: boolean;
  hasGalvanicIsolation?: boolean;
  pins: TsgPinSpec[];
  specs?: {
    vgsMaxV?: number;
    vdsMaxV?: number;
    idMaxA?: number;
    supplyVoltageV?: number;
    valueText?: string;
  };
}

export interface TsgConnectionEdge {
  id: string;
  fromNodeId: string;
  fromPinId: string;
  toNodeId: string;
  toPinId: string;
  netName: string;
  wireGaugeMm2?: number;
}

export interface TechnicalSceneGraph {
  id: string;
  title: string;
  supplyVoltageV: number;
  loadCurrentA: number;
  nodes: TsgComponentNode[];
  edges: TsgConnectionEdge[];
}

export type TsgValidationStatus = "VALID" | "WARNING" | "INVALID" | "UNKNOWN" | "REQUIRES_REVIEW";

export interface TsgValidationIssue {
  code: string;
  severity: "error" | "warning" | "unknown";
  nodeId?: string;
  pinId?: string;
  message: string;
}

export interface TsgValidationReport {
  status: TsgValidationStatus;
  canBuild: boolean;
  issues: TsgValidationIssue[];
  checkedAt: string;
}

export interface RealityBridgePackage {
  generatedAt: string;
  deterministic: true;
  projectTitle: string;
  validation: TsgValidationReport;
  canSubmitToMissionControl: boolean;
  bom: Array<{ item: string; partNumber: string; quantity: number; spec: string }>;
  wiringNetlist: Array<{ net: string; from: string; to: string; note: string }>;
  assemblySteps: string[];
  testPoints: Array<{ id: string; net: string; expected: string; caution: string }>;
  safetyWarnings: string[];
  missionControlDraft: {
    title: string;
    goal: string;
    status: "BLOCKED_BY_TSG" | "READY_FOR_REVIEW";
    steps: string[];
  };
}

export interface LocatedElementTarget {
  found: boolean;
  ambiguous?: boolean;
  clicked: false;
  level: 1 | 2 | 3 | 4 | 5;
  source: "jarvis-dom" | "firefox-ext" | "firefox-native" | "at-spi2" | "local-ocr" | "none";
  label: string;
  role: string;
  coordSpace: CoordinateSpace;
  rect: { x: number; y: number; width: number; height: number };
  centerDesktop: Vec2;
  reliable: boolean;
  confidence: number;
  reason?: string;
  candidates?: Array<{ label: string; role: string; centerDesktop: Vec2 }>;
}
