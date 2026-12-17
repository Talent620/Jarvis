/**
 * JARVIS AETHER OMNIVERSE — AetherSceneDirector & 7 Światów (Etap A3).
 *
 * Semantycznie decyduje, czy odpowiedź powinna zostać w lekkim trybie tekstowym (TEXT_FIRST),
 * czy otworzyć odpowiedni świat 3D (`THE_PRESENCE_CHAMBER`, `THE_HOLO_WORKSHOP`, `THE_ORBIT`,
 * `THE_OBSERVATORY`, `THE_COMMAND_BRIDGE`, `THE_CODE_REALM`, `THE_MEMORY_GALLERY`),
 * waliduje deklaratywne Scene Blueprints i pobiera wyłącznie prawdziwe dane z JARVIS.
 * 100% ES2019 safe.
 */
import type { AetherWorldId, QualityTier, SceneBlueprint } from "./types";

export interface AetherWorldMetadata {
  id: AetherWorldId;
  name: string;
  subtitle: string;
  defaultCameraPreset: SceneBlueprint["cameraPreset"];
  accentLabel: string;
}

export const AETHER_WORLDS: Record<AetherWorldId, AetherWorldMetadata> = {
  THE_PRESENCE_CHAMBER: {
    id: "THE_PRESENCE_CHAMBER",
    name: "Komora Obecności",
    subtitle: "Główna przestrzeń rozmowy i kontaktu wzrokowego z SYNTH",
    defaultCameraPreset: "orbit",
    accentLabel: "SYNTH / CORE",
  },
  THE_HOLO_WORKSHOP: {
    id: "THE_HOLO_WORKSHOP",
    name: "Holo-Warsztat",
    subtitle: "Elektronika, mechanika, MOSFET, silniki DC, obudowy STL i TSG",
    defaultCameraPreset: "holoHandFocus",
    accentLabel: "HOLO HANDS · TSG",
  },
  THE_ORBIT: {
    id: "THE_ORBIT",
    name: "Orbita Projektów",
    subtitle: "Rzeczywiste zadania, cele autonomiczne i kamienie milowe",
    defaultCameraPreset: "orbit",
    accentLabel: "TASKS & GOALS",
  },
  THE_OBSERVATORY: {
    id: "THE_OBSERVATORY",
    name: "Obserwatorium Danych",
    subtitle: "Analizy rynkowe, badania, benchmarki i porównania",
    defaultCameraPreset: "worldTransition",
    accentLabel: "RESEARCH",
  },
  THE_COMMAND_BRIDGE: {
    id: "THE_COMMAND_BRIDGE",
    name: "Mostek Systemowy",
    subtitle: "Rzeczywisty stan sprzętu, limitów 0.00 PLN i Desktop Companion",
    defaultCameraPreset: "followPointer",
    accentLabel: "SYSTEM 0.00 PLN",
  },
  THE_CODE_REALM: {
    id: "THE_CODE_REALM",
    name: "Przestrzeń Kodu",
    subtitle: "Architektura modułów, ślady JSONL i łatki Forge",
    defaultCameraPreset: "closeUp",
    accentLabel: "FORGE & DIFF",
  },
  THE_MEMORY_GALLERY: {
    id: "THE_MEMORY_GALLERY",
    name: "Galeria Pamięci",
    subtitle: "Fakty World Brain, blizny Experience Memory i Gesture DNA",
    defaultCameraPreset: "orbit",
    accentLabel: "WORLD BRAIN",
  },
};

export interface LiveSystemSnapshot {
  activeTasksCount: number;
  openTasksTitles: string[];
  memoryFactsCount: number;
  shadowCapabilitiesCount: number;
  backlogCount: number;
  freeProvidersReady: number;
  recommendedTier?: QualityTier;
}

const VALID_WORLDS = new Set<string>(Object.keys(AETHER_WORLDS));
const VALID_CAMERAS = new Set<string>(["orbit", "closeUp", "followPointer", "holoHandFocus", "worldTransition"]);
const UNSAFE_PAYLOAD_RE = /(?:<script\b|javascript:|eval\s*\(|new\s+Function|__proto__|constructor\s*\()/i;

/**
 * Walidator deklaratywnych Scene Blueprintów — blokuje kod wykonywalny,
 * nierealistyczną liczbę obiektów i nieznane identyfikatory światów.
 */
export function validateSceneBlueprint(bp: SceneBlueprint): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!bp || typeof bp !== "object") {
    return { valid: false, errors: ["Blueprint musi być obiektem."] };
  }
  if (!VALID_WORLDS.has(bp.world)) {
    errors.push(`Nieznany świat AETHER: ${String(bp.world)}`);
  }
  if (!VALID_CAMERAS.has(bp.cameraPreset)) {
    errors.push(`Nieznany preset kamery: ${String(bp.cameraPreset)}`);
  }
  if (!Array.isArray(bp.objects) || bp.objects.length > 24) {
    errors.push("Lista obiektów musi być tablicą maksymalnie 24 elementów.");
  }
  if (typeof bp.confidence !== "number" || bp.confidence < 0 || bp.confidence > 1) {
    errors.push("Poziom pewności (confidence) musi mieścić się w [0, 1].");
  }
  const serialized = JSON.stringify(bp);
  if (UNSAFE_PAYLOAD_RE.test(serialized)) {
    errors.push("Zablokowano próbę wstrzyknięcia kodu wykonywalnego w Scene Blueprint.");
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Planuje semantycznie najlepszy sposób prezentacji: czysty tekst vs konkretny świat AETHER.
 */
export function planSemanticScene(
  userQuery: string,
  snap: LiveSystemSnapshot,
): SceneBlueprint {
  const q = String(userQuery || "").trim();
  const lower = q.toLowerCase();
  const tier: QualityTier = snap.recommendedTier || "BALANCED";

  // 1. Silnik DC / mechanika / PWM / MOSFET / STL / elektronika -> Holo Workshop
  if (/(?:silnik\s*dc|jak\s+działa\s+silnik|dc\s*motor|wirnik|komutator)/i.test(lower)) {
    return {
      id: `bp_${Date.now()}`,
      world: "THE_HOLO_WORKSHOP",
      shouldOpen3D: true,
      mode: "SPATIAL_3D",
      intent: "explain_dc_motor",
      title: "Demonstracja przestrzenna: Silnik prądu stałego (DC)",
      objects: [
        {
          id: "demo-dc-motor",
          modelType: "DC_Motor",
          label: "Silnik DC (Stojan + Wirnik + Komutator + Szczotki)",
          position: { x: 0.42, y: 1.06, z: 0.34 },
          scale: 1,
          exploded: true,
        },
      ],
      cameraPreset: "holoHandFocus",
      focusPoint: { x: 0.28, y: 1.08, z: 0.25 },
      demoSteps: [
        "1. Stojan wytwarza stałe pole magnetyczne N -> S.",
        "2. Prąd przez szczotki i komutator płynie do uzwojeń wirnika.",
        "3. Siła elektrodynamiczna Lorentza wywołuje moment obrotowy.",
        "4. Komutator odwraca kierunek prądu co pół obrotu, utrzymując ruch.",
      ],
      qualityHint: tier,
      dataSources: ["aether.spatialModels:DC_Motor", "stlGenerator:parametric"],
      confidence: 0.96,
    };
  }

  if (/(?:pwm|mosfet|regulator|ne555|płytk|pcb|schemat|obudow|stl|tranzystor|g,\s*d\s*i\s*s|pin)/i.test(lower)) {
    return {
      id: `bp_${Date.now()}`,
      world: "THE_HOLO_WORKSHOP",
      shouldOpen3D: true,
      mode: "SPATIAL_3D",
      intent: "holo_workshop_electronics",
      title: "Holo-Warsztat: Regulator PWM 12V & MOSFET TO-220 (G / D / S)",
      objects: [
        {
          id: "demo-pwm-pcb",
          modelType: "PCB",
          label: "Płytka regulatora PWM 12V",
          position: { x: 0.26, y: 1.19, z: 0.4 },
          scale: 0.9,
        },
        {
          id: "demo-mosfet",
          modelType: "MOSFET",
          label: "MOSFET TO-220 (G · D · S)",
          position: { x: 0.48, y: 1.12, z: 0.44 },
          scale: 1.1,
          highlightPinId: "G",
        },
      ],
      cameraPreset: "holoHandFocus",
      focusPoint: { x: 0.34, y: 1.14, z: 0.36 },
      demoSteps: [
        "Prezentacja regulatora PWM na dłoni RightHandHoloAnchor.",
        "Wskazanie wyprowadzeń MOSFET-u: Bramka (G), Dren (D), Źródło (S).",
        "Walidacja Technical Scene Graph + gotowość Reality Bridge („Zróbmy to”).",
      ],
      qualityHint: tier,
      dataSources: ["aether.technicalSceneGraph", "src/lib/omni/stlGenerator.ts"],
      confidence: 0.94,
    };
  }

  // 2. Projekty i zadania -> Orbita (wyłącznie realne dane!)
  if (/(?:zadani|projekt|misj|orbita|postęp|cele|autonom)/i.test(lower)) {
    const taskCount = Math.max(0, snap.activeTasksCount);
    const orbitObjects = snap.openTasksTitles.slice(0, 6).map((title, idx) => {
      const ang = (idx / Math.max(1, Math.min(6, snap.openTasksTitles.length))) * Math.PI * 2;
      return {
        id: `orbit-task-${idx}`,
        modelType: "CPU",
        label: title,
        position: { x: Math.cos(ang) * 0.72, y: 1.05 + (idx % 2) * 0.16, z: Math.sin(ang) * 0.45 },
        scale: 0.72,
      };
    });
    return {
      id: `bp_${Date.now()}`,
      world: "THE_ORBIT",
      shouldOpen3D: true,
      mode: "SPATIAL_3D",
      intent: "mission_orbit_live",
      title: `Orbita Projektów (${taskCount} aktywnych zadań z systemu)`,
      objects: orbitObjects,
      cameraPreset: "orbit",
      focusPoint: { x: 0, y: 1.05, z: 0 },
      demoSteps: [
        `Pobrano ${taskCount} rzeczywistych zadań oraz ${snap.backlogCount} pozycji backlogu /fix.`,
        "Brak fikcyjnych węzłów — każda orbita odpowiada rekordowi ze store/SQLite.",
      ],
      qualityHint: tier,
      dataSources: ["store.data.tasks", "autonomousTasks.ts", "sqlite:forge_backlog"],
      confidence: 0.93,
    };
  }

  // 3. Kod, architektura, diff -> Przestrzeń Kodu
  if (/(?:kod|architektur|forge|worktree|diff|patch|błąd|refactor)/i.test(lower)) {
    return {
      id: `bp_${Date.now()}`,
      world: "THE_CODE_REALM",
      shouldOpen3D: true,
      mode: "SPATIAL_3D",
      intent: "code_realm_inspection",
      title: "Przestrzeń Kodu — Moduły i Izolowane Worktree",
      objects: [
        {
          id: "code-pcb-arch",
          modelType: "GPU",
          label: `Backlog /fix (${snap.backlogCount}) & Shadow (${snap.shadowCapabilitiesCount})`,
          position: { x: 0.48, y: 1.1, z: 0.25 },
          scale: 0.9,
        },
      ],
      cameraPreset: "closeUp",
      focusPoint: { x: 0.15, y: 1.1, z: 0.15 },
      demoSteps: [
        "Węzły kodu powiązane z Flight Recorderem JSONL i Git Worktree.",
      ],
      qualityHint: tier,
      dataSources: ["portable/forge/flightRecorder.mjs", "portable/forge/backlogStore.mjs"],
      confidence: 0.9,
    };
  }

  // 4. Pamięć i gesty -> Galeria Pamięci
  if (/(?:pamięć|world brain|blizn|fakty|gest|rytuał|zapamiętaj)/i.test(lower)) {
    return {
      id: `bp_${Date.now()}`,
      world: "THE_MEMORY_GALLERY",
      shouldOpen3D: true,
      mode: "SPATIAL_3D",
      intent: "memory_gallery_explore",
      title: `Galeria Pamięci (${snap.memoryFactsCount} faktów w World Brain)`,
      objects: [
        {
          id: "mem-ram",
          modelType: "RAM",
          label: `Fakty World Brain: ${snap.memoryFactsCount}`,
          position: { x: -0.45, y: 1.12, z: 0.28 },
          scale: 0.85,
        },
      ],
      cameraPreset: "orbit",
      focusPoint: { x: 0, y: 1.08, z: 0.1 },
      demoSteps: ["Przegląd zapisanych preferencji, gestów i faktów bitemporalnych."],
      qualityHint: tier,
      dataSources: ["portable/brain/worldGraph.mjs", "portable/brain/experienceMemory.mjs"],
      confidence: 0.91,
    };
  }

  // 5. Stan systemu / pulpit / Firefox / wskaż -> Mostek Systemowy
  if (/(?:stan\s+systemu|pulpit|firefox|pokaż\s+palcem|wskaż|ram|cpu|0\.00 pln)/i.test(lower)) {
    return {
      id: `bp_${Date.now()}`,
      world: "THE_COMMAND_BRIDGE",
      shouldOpen3D: true,
      mode: "SPATIAL_3D",
      intent: "command_bridge_system",
      title: "Mostek Systemowy & Desktop Companion",
      objects: [
        {
          id: "sys-psu",
          modelType: "PSU",
          label: `Polityka 0.00 PLN · Dostawców free: ${snap.freeProvidersReady}`,
          position: { x: 0.52, y: 1.02, z: 0.24 },
          scale: 0.85,
        },
      ],
      cameraPreset: "followPointer",
      focusPoint: { x: 0.2, y: 1.05, z: 0.1 },
      demoSteps: ["Stan faktycznego sprzętu, mostu przeglądarki Firefox oraz overlayu Desktop Companion."],
      qualityHint: tier,
      dataSources: ["quotaLedger", "electron/aether-companion.cjs"],
      confidence: 0.92,
    };
  }

  // 6. Proste pytania definicyjne / tekstowe -> TEXT_FIRST (nie wymuszaj 3D dla zwykłego tekstu!)
  if (q.length > 0 && !/(?:komora|presence|aether|pokaż|wizualiz|3d|scena|demonstracj|cześć|hej|witaj)/i.test(lower)) {
    return {
      id: `bp_${Date.now()}`,
      world: "THE_PRESENCE_CHAMBER",
      shouldOpen3D: false,
      mode: "TEXT_FIRST",
      intent: "text_response_preferred",
      title: "Tryb tekstowy (3D niekonieczne)",
      objects: [],
      cameraPreset: "orbit",
      focusPoint: { x: 0, y: 1.05, z: 0 },
      demoSteps: ["Dla tego zapytania czysty tekst/czat jest szybszy i czytelniejszy niż pełna scena 3D."],
      qualityHint: tier,
      dataSources: ["AetherSceneDirector:policy"],
      confidence: 0.88,
    };
  }

  // 7. Domyślnie: Komora Obecności
  return {
    id: `bp_${Date.now()}`,
    world: "THE_PRESENCE_CHAMBER",
    shouldOpen3D: true,
    mode: "SPATIAL_3D",
    intent: "presence_chamber",
    title: "Komora Obecności SYNTH",
    objects: [],
    cameraPreset: "orbit",
    focusPoint: { x: 0, y: 1.08, z: 0 },
    demoSteps: ["Obecność SYNTH aktywna w głównym światle pracowni."],
    qualityHint: tier,
    dataSources: ["AetherPresenceEngine"],
    confidence: 0.95,
  };
}
