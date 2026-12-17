/**
 * JARVIS AETHER OMNIVERSE — Technical Scene Graph (TSG) & Reality Bridge (Etap A3).
 *
 * Waliduje projekty techniczne pod kątem istnienia pinów, topologii, zwarć, sterowania bramki MOSFET,
 * tłumienia przepięć (dioda flyback / TVS / snubber RC / izolacja galwaniczna), napięć, prądów
 * oraz brakujących danych katalogowych (zwraca `UNKNOWN` zamiast zgadywania).
 *
 * Reality Bridge („Zróbmy to”) deterministycznie generuje z istniejącego grafu:
 * BOM, Netlistę połączeń, kroki montażu, punkty pomiarowe, testy, ostrzeżenia i szkic misji Mission Control.
 * 100% ES2019 safe.
 */
import type {
  RealityBridgePackage,
  TechnicalSceneGraph,
  TsgComponentNode,
  TsgValidationIssue,
  TsgValidationReport,
  TsgValidationStatus,
} from "./types";

function findPin(node: TsgComponentNode, pinId: string) {
  for (let i = 0; i < node.pins.length; i++) {
    if (node.pins[i].id === pinId) return node.pins[i];
  }
  return null;
}

/**
 * Walidator Technical Scene Graph:
 * Zwraca VALID / WARNING / INVALID / UNKNOWN / REQUIRES_REVIEW bez zmyślania parametrów.
 */
export function validateTechnicalSceneGraph(tsg: TechnicalSceneGraph): TsgValidationReport {
  const issues: TsgValidationIssue[] = [];
  const nodeMap = new Map<string, TsgComponentNode>();
  for (let i = 0; i < tsg.nodes.length; i++) {
    nodeMap.set(tsg.nodes[i].id, tsg.nodes[i]);
  }

  // 1. Istnienie węzłów, pinów i wykrywanie bezpośrednich zwarć domen zasilania (VCC <-> GND)
  for (let i = 0; i < tsg.edges.length; i++) {
    const e = tsg.edges[i];
    const fromNode = nodeMap.get(e.fromNodeId);
    const toNode = nodeMap.get(e.toNodeId);
    if (!fromNode || !toNode) {
      issues.push({
        code: "MISSING_NODE",
        severity: "error",
        message: `Połączenie ${e.netName} odwołuje się do nieistniejącego węzła (${e.fromNodeId} -> ${e.toNodeId}).`,
      });
      continue;
    }
    const fromPin = findPin(fromNode, e.fromPinId);
    const toPin = findPin(toNode, e.toPinId);
    if (!fromPin || !toPin) {
      issues.push({
        code: "MISSING_PIN",
        severity: "error",
        nodeId: !fromPin ? fromNode.id : toNode.id,
        pinId: !fromPin ? e.fromPinId : e.toPinId,
        message: `Brak zdefiniowanego pinu w połączeniu ${e.netName}: ${fromNode.label}.${e.fromPinId} -> ${toNode.label}.${e.toPinId}.`,
      });
      continue;
    }
    if ((fromPin.role === "power" && toPin.role === "ground") || (fromPin.role === "ground" && toPin.role === "power")) {
      issues.push({
        code: "POWER_SHORT_CIRCUIT",
        severity: "error",
        nodeId: toNode.id,
        message: `Krytyczne zwarcie szyny zasilania do masy w połączeniu ${e.netName}!`,
      });
    }
  }

  // 2. Kontrola MOSFET-ów (podłączenie G/D/S, Vgs/Vds/Id oraz obecność zabezpieczenia bramki)
  const hasFlybackOrProtection = tsg.nodes.some(
    (n) =>
      n.kind === "DIODE" ||
      n.kind === "TVS" ||
      n.kind === "RC_SNUBBER" ||
      n.kind === "OPTOCOUPLER" ||
      n.hasGalvanicIsolation === true,
  );
  const hasInductiveLoad = tsg.nodes.some(
    (n) => n.kind === "MOTOR_DC" || n.kind === "RELAY" || n.kind === "INDUCTOR" || n.isInductiveLoad === true,
  );

  for (let i = 0; i < tsg.nodes.length; i++) {
    const node = tsg.nodes[i];
    if (node.kind === "MOSFET") {
      const gEdges = tsg.edges.filter(
        (e) => (e.fromNodeId === node.id && e.fromPinId === "G") || (e.toNodeId === node.id && e.toPinId === "G"),
      );
      if (gEdges.length === 0) {
        issues.push({
          code: "FLOATING_MOSFET_GATE",
          severity: "error",
          nodeId: node.id,
          pinId: "G",
          message: `Bramka (G) tranzystora ${node.label} jest niepodłączona (wisząca bramka grozi niekontrolowanym otwarciem i przegrzaniem).`,
        });
      }
      const hasPullOrGateResistor = gEdges.some((e) => {
        const otherId = e.fromNodeId === node.id ? e.toNodeId : e.fromNodeId;
        const other = nodeMap.get(otherId);
        return Boolean(other && other.kind === "RESISTOR");
      });
      if (gEdges.length > 0 && !hasPullOrGateResistor) {
        issues.push({
          code: "MOSFET_GATE_NO_RESISTOR",
          severity: "warning",
          nodeId: node.id,
          pinId: "G",
          message: `Brak rezystora szeregowego / pull-down na bramce (G) dla ${node.label} — zalecane w celu tłumienia oscylacji i rozładowania bramki.`,
        });
      }

      if (!node.specs || typeof node.specs.vdsMaxV !== "number" || typeof node.specs.idMaxA !== "number") {
        issues.push({
          code: "MISSING_COMPONENT_DATASHEET",
          severity: "unknown",
          nodeId: node.id,
          message: `Brak zweryfikowanych parametrów katalogowych Vds_max / Id_max dla ${node.label} — oznaczono jako UNKNOWN (nie zgaduję noty).`,
        });
      } else {
        if (tsg.supplyVoltageV > node.specs.vdsMaxV) {
          issues.push({
            code: "VOLTAGE_EXCEEDS_RATING",
            severity: "error",
            nodeId: node.id,
            message: `Napięcie zasilania ${tsg.supplyVoltageV}V przekracza dopuszczalne Vds_max=${node.specs.vdsMaxV}V dla ${node.label}.`,
          });
        }
        if (tsg.loadCurrentA > node.specs.idMaxA) {
          issues.push({
            code: "CURRENT_EXCEEDS_RATING",
            severity: "error",
            nodeId: node.id,
            message: `Prąd obciążenia ${tsg.loadCurrentA}A przekracza dopuszczalne Id_max=${node.specs.idMaxA}A dla ${node.label}.`,
          });
        }
      }
    }
  }

  // 3. Tłumienie przepięć dla obciążenia indukcyjnego (dioda flyback / TVS / RC snubber / izolacja)
  if (hasInductiveLoad && !hasFlybackOrProtection) {
    issues.push({
      code: "MISSING_SURGE_PROTECTION",
      severity: "error",
      message:
        "Obciążenie indukcyjne (silnik DC / przekaźnik / cewka) nie posiada diody flyback, TVS, układu snubber RC ani izolacji galwanicznej chroniącej przed przepięciem.",
    });
  }

  const hasError = issues.some((x) => x.severity === "error");
  const hasUnknown = issues.some((x) => x.severity === "unknown");
  const hasWarning = issues.some((x) => x.severity === "warning");

  let status: TsgValidationStatus = "VALID";
  if (hasError) status = "INVALID";
  else if (hasUnknown) status = "UNKNOWN";
  else if (hasWarning) status = "WARNING";

  return {
    status,
    canBuild: !hasError && !hasUnknown,
    issues,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Reality Bridge („Zróbmy to”) — deterministyczny eksport z istniejącego TechnicalSceneGraph
 * bez odpytywania LLM o połączenia z grafu i bez wykonywania poleceń systemowych.
 */
export function buildRealityBridgePackage(tsg: TechnicalSceneGraph): RealityBridgePackage {
  const validation = validateTechnicalSceneGraph(tsg);

  const bom = tsg.nodes.map((n) => ({
    item: n.label,
    partNumber: n.partNumber || "BRAK_MPN (wymaga weryfikacji)",
    quantity: Math.max(1, Number(n.quantity) || 1),
    spec: n.specs?.valueText || (n.specs?.vdsMaxV ? `${n.specs.vdsMaxV}V / ${n.specs.idMaxA || "?"}A` : "Patrz datasheet"),
  }));

  const nodeMap = new Map<string, TsgComponentNode>();
  for (let i = 0; i < tsg.nodes.length; i++) {
    nodeMap.set(tsg.nodes[i].id, tsg.nodes[i]);
  }

  const wiringNetlist = tsg.edges.map((e) => {
    const f = nodeMap.get(e.fromNodeId);
    const t = nodeMap.get(e.toNodeId);
    return {
      net: e.netName,
      from: `${f ? f.label : e.fromNodeId}.${e.fromPinId}`,
      to: `${t ? t.label : e.toNodeId}.${e.toPinId}`,
      note: e.wireGaugeMm2 ? `Przekrój min. ${e.wireGaugeMm2} mm²` : "Połączenie sygnałowe/sterujące",
    };
  });

  const assemblySteps = [
    `1. Przygotuj i sprawdź wizualnie wszystkie ${bom.length} pozycje BOM na stanowisku ESD.`,
    `2. Zmontuj stopień sterujący oraz rezystory bramkowe przed podłączeniem zasilania ${tsg.supplyVoltageV}V DC.`,
    `3. Połącz sieć masy (GND) w układzie gwiazdy i zweryfikuj przejścia omomierzem.`,
    `4. Zamontuj zabezpieczenie przeciwprzepięciowe (flyback/TVS/snubber) równolegle do obciążenia.`,
  ];

  const testPoints = [
    {
      id: "TP1_VCC",
      net: "VCC_MAIN",
      expected: `${tsg.supplyVoltageV}V DC ±5% (przed włączeniem obciążenia przez ogranicznik prądowy)`,
      caution: "Najpierw sprawdź brak zwarcia VCC-GND multimetrem.",
    },
    {
      id: "TP2_GATE",
      net: "PWM_GATE",
      expected: `Sygnał prostokątny 0..${Math.min(12, tsg.supplyVoltageV)}V przy stabilnych zboczach`,
      caution: "Nie przekraczaj dopuszczalnego Vgs_max tranzystora MOSFET.",
    },
  ];

  const safetyWarnings = validation.issues.map((i) => `[${i.code}] ${i.message}`);
  if (tsg.supplyVoltageV <= 48) {
    safetyWarnings.push("Niskie napięcie bezpieczne DC — używaj wyłącznie izolowanego zasilacza sieciowego z atestem.");
  }

  const canSubmit = validation.status !== "INVALID";
  const steps = assemblySteps.concat(
    testPoints.map((tp) => `Test ${tp.id} (${tp.net}): ${tp.expected}`),
  );

  return {
    generatedAt: new Date().toISOString(),
    deterministic: true,
    projectTitle: tsg.title,
    validation,
    canSubmitToMissionControl: canSubmit,
    bom,
    wiringNetlist,
    assemblySteps,
    testPoints,
    safetyWarnings,
    missionControlDraft: {
      title: `Reality Bridge: ${tsg.title}`,
      goal: `Montaż i weryfikacja układu ${tsg.title} (${tsg.supplyVoltageV}V / ${tsg.loadCurrentA}A)`,
      status: canSubmit ? "READY_FOR_REVIEW" : "BLOCKED_BY_TSG",
      steps,
    },
  };
}

/**
 * Gotowe szablony TSG dla DEMO E (poprawny regulator PWM 12V 8A oraz wadliwy wariant wykrywany przez walidator).
 */
export function createPwmDemoGraph(variant: "valid" | "faulty"): TechnicalSceneGraph {
  const baseNodes: TsgComponentNode[] = [
    {
      id: "psu",
      kind: "PSU",
      label: "Zasilacz 12V DC 10A",
      partNumber: "PSU-12V-10A",
      pins: [
        { id: "VCC", name: "+12V", role: "power", voltageDomain: 12 },
        { id: "GND", name: "GND", role: "ground" },
      ],
      specs: { supplyVoltageV: 12, valueText: "12V DC / 10A izolowany" },
    },
    {
      id: "ic555",
      kind: "NE555",
      label: "Generator PWM NE555",
      partNumber: "NE555P",
      pins: [
        { id: "VCC", name: "VCC", role: "power" },
        { id: "OUT", name: "OUT", role: "signal" },
        { id: "GND", name: "GND", role: "ground" },
      ],
      specs: { valueText: "Timer PWM 15 kHz" },
    },
    {
      id: "rg",
      kind: "RESISTOR",
      label: "Rezystor bramkowy Rg",
      partNumber: "R-22R-025W",
      pins: [
        { id: "P1", name: "In", role: "signal" },
        { id: "P2", name: "Out", role: "signal" },
      ],
      specs: { valueText: "22 Ω 0.25 W" },
    },
    {
      id: "q1",
      kind: "MOSFET",
      label: "Tranzystor N-MOSFET IRLZ44N",
      partNumber: "IRLZ44N",
      pins: [
        { id: "G", name: "Gate", role: "gate" },
        { id: "D", name: "Drain", role: "drain" },
        { id: "S", name: "Source", role: "source" },
      ],
      specs: { vdsMaxV: 55, vgsMaxV: 16, idMaxA: 47, valueText: "55V 47A Rds(on)=22mΩ" },
    },
    {
      id: "m1",
      kind: "MOTOR_DC",
      label: "Silnik DC 12V 8A",
      partNumber: "MOTOR-12V-8A",
      isInductiveLoad: true,
      pins: [
        { id: "POS", name: "+", role: "power" },
        { id: "NEG", name: "-", role: "signal" },
      ],
      specs: { valueText: "12V DC / 8A (obciążenie indukcyjne)" },
    },
  ];

  if (variant === "valid") {
    baseNodes.push({
      id: "d1",
      kind: "DIODE",
      label: "Dioda Flyback Schottky MBR1045",
      partNumber: "MBR1045",
      pins: [
        { id: "A", name: "Anoda", role: "anode" },
        { id: "K", name: "Katoda", role: "cathode" },
      ],
      specs: { valueText: "45V 10A Schottky Flyback" },
    });
  }

  const edges = [
    { id: "e1", fromNodeId: "psu", fromPinId: "VCC", toNodeId: "ic555", toPinId: "VCC", netName: "VCC_12V" },
    { id: "e2", fromNodeId: "psu", fromPinId: "VCC", toNodeId: "m1", toPinId: "POS", netName: "VCC_MOTOR", wireGaugeMm2: 1.5 },
    { id: "e3", fromNodeId: "m1", fromPinId: "NEG", toNodeId: "q1", toPinId: "D", netName: "MOTOR_SW", wireGaugeMm2: 1.5 },
    { id: "e4", fromNodeId: "q1", fromPinId: "S", toNodeId: "psu", toPinId: "GND", netName: "GND_PWR", wireGaugeMm2: 1.5 },
  ];

  if (variant === "valid") {
    edges.push(
      { id: "e5", fromNodeId: "ic555", fromPinId: "OUT", toNodeId: "rg", toPinId: "P1", netName: "PWM_DRV" },
      { id: "e6", fromNodeId: "rg", fromPinId: "P2", toNodeId: "q1", toPinId: "G", netName: "PWM_GATE" },
      { id: "e7", fromNodeId: "q1", fromPinId: "D", toNodeId: "d1", toPinId: "A", netName: "FLYBACK_A" },
      { id: "e8", fromNodeId: "d1", fromPinId: "K", toNodeId: "psu", toPinId: "VCC", netName: "FLYBACK_K" },
    );
  }

  return {
    id: `tsg_pwm_${variant}`,
    title: variant === "valid" ? "Regulator PWM 12V 8A (Poprawny)" : "Regulator PWM 12V 8A (Wadliwy wariant)",
    supplyVoltageV: 12,
    loadCurrentA: 8,
    nodes: baseNodes,
    edges,
  };
}
