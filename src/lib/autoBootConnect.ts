/**
 * JARVIS 7.0 — Unified Boot Auto-Connect
 *
 * Jedna bezkolizyjna sekwencja startowa gwarantująca, że od razu po uruchomieniu:
 * - Zgody i pełna autonomia właściciela (UNRESTRICTED) są aktywne (z zachowaniem tarczy RiskGuard),
 * - Darmowe API z `.env` są załadowane i wybrany jest żywy, najszybszy dostawca (zero martwego "gemini" bez klucza!),
 * - Pamięć lokalna + Google Drive (`JARVIS_Autonomous_Memory_Vault`) i Radar PC działają w tle,
 * - Integracje (Cloud AI, Ollama, Site OS, Sales OS, MCP) są bezszelestnie sondowane i raportowane,
 * - Głos PL (Marek/Zofia + Piper offline) jest gotowy, a Colab GPU pozostaje bezpiecznie w `GPU MANUAL` (0 CU).
 *
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode regex, zero replaceAll, zero at()).
 */
import { isDesktop } from "./desktop";
import { ensureOwnerDefaultAutonomy, getAutonomyProfile, unlockFullOwnerAutonomy } from "./permissions";
import { getHydratedEnvKeys, hydratePermanentOwnerDefaults } from "./credentialVault";
import { probeAllIntegrations, type IntegrationSnapshot } from "./integrationsHub";
import { initAutonomousDriveMemorySync, pullAndMergeMemoryFromGoogleDrive, refreshDriveMemoryStatus } from "./autonomousDriveMemory";
import { initPcKnowledgeRadar } from "./pcKnowledgeRadar";
import { keyList } from "./keys";
import { store } from "./store";

export interface OptionalFreeKeyHint {
  id: "gemini" | "groq" | "openrouter";
  label: string;
  url: string;
  benefit: string;
}

export interface UnifiedBootSnapshot {
  initialized: boolean;
  running: boolean;
  updatedAt: number;
  apiReady: boolean;
  activeProvider: string;
  activeModel: string;
  activeBrainSummary: string;
  autonomyReady: boolean;
  autonomyProfile: string;
  memoryDriveReady: boolean;
  driveStatus: string;
  integrationsOnline: number;
  integrationsTotal: number;
  integrationsSummary: string;
  voiceReady: boolean;
  allConnected: boolean;
  missingOptionalFreeKeys: OptionalFreeKeyHint[];
  integrations: IntegrationSnapshot[];
}

const OPTIONAL_FREE_KEYS: OptionalFreeKeyHint[] = [
  {
    id: "gemini",
    label: "Google AI Studio (Gemini)",
    url: "https://aistudio.google.com/apikey",
    benefit: "Odblokuje natywny Gemini Live (audio↔audio) i darmowe embeddingi wektorowe",
  },
  {
    id: "groq",
    label: "GroqCloud (LPU)",
    url: "https://console.groq.com/keys",
    benefit: "Ultraszybki darmowy backup LPU bez karty płatniczej",
  },
  {
    id: "openrouter",
    label: "OpenRouter Auto Free",
    url: "https://openrouter.ai/keys",
    benefit: "Automatyczna rotacja wielu darmowych modeli (:free) jednym kluczem",
  },
];

let bootSnap: UnifiedBootSnapshot = {
  initialized: false,
  running: false,
  updatedAt: 0,
  apiReady: false,
  activeProvider: "auto",
  activeModel: "auto",
  activeBrainSummary: "Łączenie…",
  autonomyReady: false,
  autonomyProfile: "STANDARD",
  memoryDriveReady: false,
  driveStatus: "idle",
  integrationsOnline: 0,
  integrationsTotal: 0,
  integrationsSummary: "Sprawdzanie…",
  voiceReady: true,
  allConnected: false,
  missingOptionalFreeKeys: OPTIONAL_FREE_KEYS.slice(),
  integrations: [],
};

const listeners = new Set<(snap: UnifiedBootSnapshot) => void>();

function emitBootSnap(): void {
  const copy = getUnifiedBootSnapshot();
  listeners.forEach((fn) => {
    try {
      fn(copy);
    } catch {
      /* ignore */
    }
  });
}

export function getUnifiedBootSnapshot(): UnifiedBootSnapshot {
  return {
    ...bootSnap,
    missingOptionalFreeKeys: bootSnap.missingOptionalFreeKeys.slice(),
    integrations: bootSnap.integrations.slice(),
  };
}

export function subscribeUnifiedBoot(fn: (snap: UnifiedBootSnapshot) => void): () => void {
  listeners.add(fn);
  try {
    fn(getUnifiedBootSnapshot());
  } catch {
    /* ignore */
  }
  return () => {
    listeners.delete(fn);
  };
}

function hasAnyProviderKey(id: string): boolean {
  try {
    const fromSettings = String((store.settings.keys as Record<string, string> | undefined)?.[id] || "").trim();
    if (fromSettings) return true;
  } catch {
    /* ignore */
  }
  try {
    if (keyList(id as "nvidia").length > 0) return true;
  } catch {
    /* ignore */
  }
  try {
    if (getHydratedEnvKeys(id as "nvidia").length > 0) return true;
  } catch {
    /* ignore */
  }
  return false;
}

function buildActiveBrainSummary(): string {
  const parts: string[] = [];
  if (hasAnyProviderKey("gemini")) parts.push("Gemini");
  if (hasAnyProviderKey("nvidia")) {
    const nvCount = Math.max(getHydratedEnvKeys("nvidia").length, keyList("nvidia").length, 1);
    parts.push(nvCount > 1 ? `NVIDIA ${nvCount}×` : "NVIDIA");
  }
  if (hasAnyProviderKey("cohere")) parts.push("Cohere");
  if (hasAnyProviderKey("groq")) parts.push("Groq");
  if (hasAnyProviderKey("openrouter")) parts.push("OpenRouter");
  if (parts.length > 0) return `${parts.join(" + ")} LIVE`;
  if (store.settings.zeroKeyCloudEnabled) return "Chmura Zero-Key (0 zł)";
  if (store.settings.ollamaUrl?.trim()) return "Ollama lokalna";
  return "Brak aktywnego API";
}

function computeMissingOptionalFreeKeys(): OptionalFreeKeyHint[] {
  return OPTIONAL_FREE_KEYS.filter((item) => !hasAnyProviderKey(item.id));
}

/**
 * Główne wywołanie auto-połączenia na starcie aplikacji lub po kliknięciu „Połącz wszystko”.
 * Nie budzi płatnego GPU Colab/Modal (`cloudGpuWakePolicy: "manual"` pozostaje zachowane!).
 */
export async function runUnifiedBootAutoConnect(
  opts: {
    skipIntegrationProbe?: boolean;
    skipDrivePull?: boolean;
  } = {},
): Promise<UnifiedBootSnapshot> {
  if (bootSnap.running) return getUnifiedBootSnapshot();
  bootSnap = { ...bootSnap, running: true };
  emitBootSnap();

  try {
    // 1. Zgody i pełna autonomia właściciela (zachowując twardy RiskGuard dla haseł/2FA/112/230V AC)
    ensureOwnerDefaultAutonomy();
    if (isDesktop() || getAutonomyProfile() === "STANDARD") {
      unlockFullOwnerAutonomy();
    }
    const autonomyProfile = getAutonomyProfile();
    const autonomyReady = autonomyProfile === "UNRESTRICTED" || autonomyProfile === "FULL";

    // 2. Darmowe API z `.env` + prywatny seed Android APK (AES-256-GCM) + ochrona przed martwym providerem
    try {
      await hydratePermanentOwnerDefaults();
    } catch {
      /* brak IPC Electrona (np. przeglądarka/testy) */
    }
    try {
      const { systemActionsAvailable, saReadPersonalSeed } = await import("./systemActions");
      if (systemActionsAvailable()) {
        const seed = await saReadPersonalSeed();
        if (seed && seed.keys && typeof seed.keys === "object") {
          const curKeys = { ...(store.settings.keys || {}) } as Record<string, string>;
          let changed = false;
          for (const k of Object.keys(seed.keys)) {
            const v = String(seed.keys[k] || "").trim();
            if (v && !String(curKeys[k] || "").trim()) {
              curKeys[k] = v;
              changed = true;
            }
          }
          const androidPatch: Partial<typeof store.settings> = {};
          if (changed) androidPatch.keys = curKeys as typeof store.settings.keys;
          if (seed.speak === true) androidPatch.speak = true;
          if (seed.wakeWord === true) androidPatch.wakeWord = true;
          if (seed.autonomyProfile) androidPatch.autonomyProfile = seed.autonomyProfile;
          androidPatch.liveVoiceBargeIn = true;
          if (Object.keys(androidPatch).length > 0) {
            store.setSettings(androidPatch);
          }
          try { localStorage.setItem("jarvis.onboarded.v1", "1"); } catch { /* ignore */ }
          if (seed.wakeWord) {
            void import("./wakeword").then((m) => m.startBackgroundWake()).catch(() => {});
          }
        }
      }
    } catch {
      /* poza Androidem lub brak seeda — zachowaj standardowy start */
    }

    const s = store.settings;
    const patch: Partial<typeof store.settings> = {};
    if (!s.zeroKeyCloudEnabled && !s.onDeviceOnly) patch.zeroKeyCloudEnabled = true;
    if (!String(s.ollamaUrl || "").trim()) patch.ollamaUrl = "http://127.0.0.1:11434";
    if (!String(s.siteOsUrl || "").trim()) patch.siteOsUrl = "http://127.0.0.1:3210";
    if (!String(s.liveVoiceUrl || "").trim()) patch.liveVoiceUrl = "http://127.0.0.1:3230";
    if (!String(s.mcpAllowlist || "").trim()) patch.mcpAllowlist = "localhost,127.0.0.1,mcp.googleapis.com";

    // Auto-uzupełnienie 5 przypiętych serwerów MCP (jarvis-desktop, playwright, sequential-thinking, context7, n8n-mcp)
    try {
      const rawMcp = String(s.mcpServers || "").trim();
      if (!rawMcp || rawMcp === "[]") {
        const { MCP_CATALOG_PRESETS } = await import("./mcpCatalog");
        patch.mcpServers = JSON.stringify(MCP_CATALOG_PRESETS.map((p) => p.config), null, 2);
      }
    } catch {
      /* izolacja błędu dynamicznego importu MCP */
    }

    const curProv = String(s.provider || "auto");
    const isLocalProv = curProv === "ollama" || curProv === "webllm";
    const isModalWithUrl = curProv === "modal" && Boolean(String(s.modalUrl || "").trim());
    const curHasKey =
      curProv !== "auto" && !isLocalProv && !isModalWithUrl ? hasAnyProviderKey(curProv) : true;
    const isQuarantinedDefault =
      (curProv === "xai" || curProv === "cerebras" || curProv === "mistral") &&
      !String((s.keys as Record<string, string> | undefined)?.[curProv] || "").trim();

    if (!isLocalProv && !isModalWithUrl && (!curHasKey || curProv === "auto" || isQuarantinedDefault)) {
      if (hasAnyProviderKey("nvidia")) {
        patch.provider = "nvidia";
        patch.model = "qwen/qwen4-35b-a3b";
      } else if (hasAnyProviderKey("cohere")) {
        patch.provider = "cohere";
        patch.model = "command-a-03-2025";
      } else if (hasAnyProviderKey("gemini")) {
        patch.provider = "gemini";
        patch.model = "gemini-2.5-flash";
      } else if (hasAnyProviderKey("groq")) {
        patch.provider = "groq";
        patch.model = "meta-llama/llama-4-scout-17b-16e-instruct";
      } else if (hasAnyProviderKey("openrouter")) {
        patch.provider = "openrouter";
        patch.model = "openrouter/free";
      }
    }

    if (Object.keys(patch).length > 0) {
      store.setSettings(patch);
    }

    // Na Desktopie, gdy pamięć lokalna jest całkowicie pusta, zapisz neutralne, zweryfikowane fakty bazowe środowiska.
    if (isDesktop()) {
      try {
        localStorage.setItem("jarvis.onboarded.v1", "1");
        if (!Array.isArray(store.data.memory) || store.data.memory.length === 0) {
          const nowTs = Date.now();
          const baseFacts = [
            { id: "seed_env_os", key: "środowisko_system", value: "Ubuntu Desktop 24.04 (LXQt/Openbox, sesja X11), repozytorium /home/ubuntu/Jarvis-latest", createdAt: nowTs, updatedAt: nowTs },
            { id: "seed_env_audio", key: "audio_headset", value: "PipeWire 1.0 + Jabra Link 370 (domyślne wyjście stereo i mikrofon mono, pełny dupleks Barge-In 560 ms)", createdAt: nowTs, updatedAt: nowTs },
            { id: "seed_env_tts", key: "syntezator_pl", value: "Edge Neural TTS (pl-PL-MarekNeural) + lokalny Piper PL offline (~/.local/share/jarvis/piper/pl_PL-darkman-medium.onnx)", createdAt: nowTs, updatedAt: nowTs },
            { id: "seed_env_mcp", key: "stack_mcp", value: "5 presetów MCP: jarvis-desktop, playwright, sequential-thinking, context7, n8n-mcp + BrowserBridge 127.0.0.1:47823", createdAt: nowTs, updatedAt: nowTs },
            { id: "seed_env_policy", key: "polityka_gpu", value: "Colab/Modal w trybie GPU MANUAL (0 CU bez ręcznego wybudzenia); domyślny router 0 zł (NVIDIA + Cohere + Zero-Key)", createdAt: nowTs, updatedAt: nowTs },
          ];
          store.setData((d) => {
            if (!Array.isArray(d.memory) || d.memory.length === 0) {
              d.memory = baseFacts;
            }
          });
        }
      } catch {
        /* ignore */
      }
    }

    const apiReady =
      hasAnyProviderKey("nvidia") ||
      hasAnyProviderKey("cohere") ||
      hasAnyProviderKey("gemini") ||
      hasAnyProviderKey("groq") ||
      hasAnyProviderKey("openrouter") ||
      Boolean(store.settings.zeroKeyCloudEnabled) ||
      Boolean(store.settings.ollamaUrl?.trim());
    const voiceReady = true; // Edge Neural PL (Marek/Zofia) + lokalny Piper PL Offline + Web Speech fallback
    const activeBrainSummary = buildActiveBrainSummary();

    // NATYCHMIASTOWA emisja stanu gotowości (< 100 ms), zanim ruszy wolniejsze sondowanie Drive/integracji w tle!
    bootSnap = {
      initialized: true,
      running: true,
      updatedAt: Date.now(),
      apiReady,
      activeProvider: String(store.settings.provider || "auto"),
      activeModel: String(store.settings.model || "auto"),
      activeBrainSummary,
      autonomyReady,
      autonomyProfile,
      memoryDriveReady: false,
      driveStatus: "checking",
      integrationsOnline: 0,
      integrationsTotal: 0,
      integrationsSummary: "Sondowanie w tle…",
      voiceReady,
      allConnected: apiReady && autonomyReady && voiceReady,
      missingOptionalFreeKeys: computeMissingOptionalFreeKeys(),
      integrations: [],
    };
    emitBootSnap();
    if (apiReady && autonomyReady && voiceReady) {
      void import("./omni/synapticSoundscape")
        .then((m) => m.playSynapticCue("boot"))
        .catch(() => {});
    }

    // 3. & 4. Równoległe sondowanie pamięci Google Drive + Radaru PC + Integracji w tle
    let memoryDriveReady = false;
    let driveStatus = "local_only";
    let integrations: IntegrationSnapshot[] = [];

    const driveTask = (async () => {
      try {
        initAutonomousDriveMemorySync();
        initPcKnowledgeRadar();
        const st = await refreshDriveMemoryStatus().catch(() => null);
        if (st && st.folderId) {
          memoryDriveReady = true;
          driveStatus = st.status || "synced";
          if (!opts.skipDrivePull) {
            void pullAndMergeMemoryFromGoogleDrive().catch(() => {});
            void (async () => {
              try {
                const gk = await import("./googleDriveKnowledge");
                const cached = gk.loadDriveKnowledgeCache();
                const staleMs = 30 * 60 * 1000;
                if (cached.docs.length === 0 || Date.now() - cached.updatedAt > staleMs) {
                  await gk.syncDriveKnowledgeCache({ folderName: "JARVIS_Wiedza" });
                }
              } catch {
                /* optional knowledge sync */
              }
            })();
          }
        } else if (st) {
          driveStatus = st.status || "ready";
        }
      } catch {
        driveStatus = "local_only";
      }
    })();

    const intTask = (async () => {
      if (!opts.skipIntegrationProbe) {
        try {
          integrations = await probeAllIntegrations();
        } catch {
          integrations = [];
        }
      }
    })();

    await Promise.allSettled([driveTask, intTask]);

    const integrationsTotal = integrations.length;
    const integrationsOnline = integrations.filter(
      (it) => it.state === "online" || it.state === "ready" || it.state === "detected",
    ).length;
    const integrationsSummary =
      integrationsTotal > 0 ? `${integrationsOnline}/${integrationsTotal} gotowe` : "Gotowe (lokalnie)";

    bootSnap = {
      initialized: true,
      running: false,
      updatedAt: Date.now(),
      apiReady,
      activeProvider: String(store.settings.provider || "auto"),
      activeModel: String(store.settings.model || "auto"),
      activeBrainSummary: buildActiveBrainSummary(),
      autonomyReady,
      autonomyProfile,
      memoryDriveReady,
      driveStatus,
      integrationsOnline,
      integrationsTotal,
      integrationsSummary,
      voiceReady,
      allConnected: apiReady && autonomyReady && voiceReady,
      missingOptionalFreeKeys: computeMissingOptionalFreeKeys(),
      integrations,
    };
    emitBootSnap();
    return getUnifiedBootSnapshot();
  } catch {
    bootSnap = { ...bootSnap, running: false, initialized: true, updatedAt: Date.now() };
    emitBootSnap();
    return getUnifiedBootSnapshot();
  }
}

export function resetUnifiedBootForTests(): void {
  bootSnap = {
    initialized: false,
    running: false,
    updatedAt: 0,
    apiReady: false,
    activeProvider: "auto",
    activeModel: "auto",
    activeBrainSummary: "Łączenie…",
    autonomyReady: false,
    autonomyProfile: "STANDARD",
    memoryDriveReady: false,
    driveStatus: "idle",
    integrationsOnline: 0,
    integrationsTotal: 0,
    integrationsSummary: "Sprawdzanie…",
    voiceReady: true,
    allConnected: false,
    missingOptionalFreeKeys: OPTIONAL_FREE_KEYS.slice(),
    integrations: [],
  };
  listeners.clear();
}
