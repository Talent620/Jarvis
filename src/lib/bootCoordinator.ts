/**
 * JARVIS Always-Ready Boot Coordinator (v5.4.0)
 *
 * Warstwa koordynacji startu nad istniejącymi `SystemDoctor`, `ModalControl`,
 * `GlobalCostLedger`, `EngineManager` oraz `TaskCheckpointLedger`.
 *
 * Zasady:
 *  - ZERO blokowania interfejsu przy uruchamianiu aplikacji i brak nieuzasadnionych okien błędów.
 *  - Ujawnia uczciwy stan gotowości (`CONVERSATION_READY`, `VOICE_READY`, `BRAIN_WARMING_UP`,
 *    `BRAIN_READY`, `EXECUTOR_READY`, `COMPUTER_USE_READY`, `VISION_READY`, `READY_DEGRADED`,
 *    `RECONNECTING`, `NEEDS_OWNER_ACTION`).
 *  - Daje natychmiastową gotowość rozmowy z szybkiego zapasu, podczas gdy Modal Brain + Modal Voice
 *    wybudzają się asynchronicznie w tle i płynnie przejmują sterowanie po weryfikacji.
 *  - Zapamiętuje ostatni zweryfikowany profil mózgu/głosu (`lastVerifiedBrainProfile`) i wczytuje
 *    skrót niedokończonej pracy z `taskCheckpointLedger`.
 *
 * 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */
import { isDesktop } from "./desktop";
import { refreshAllEnginesStatus } from "./engineManager";
import { evaluateProviderCostAllowance } from "./globalCostLedger";
import { primaryKey } from "./keys";
import {
  getCloudGpuWakePolicy,
  getModalStatus,
  isCloudGpuAutoWakeAllowed,
  isModalServerlessUrl,
  startModalWakeInBackground,
  type ModalRuntimeStatus,
} from "./modalControl";
import { store } from "./store";
import { runSystemDoctor } from "./systemDoctor";
import { buildResumeWorkBriefing } from "./taskCheckpointLedger";
import { resolveVoiceEngine } from "./autocore/gateway";

export interface BootReadinessFlags {
  CONVERSATION_READY: boolean;
  VOICE_READY: boolean;
  BRAIN_WARMING_UP: boolean;
  BRAIN_READY: boolean;
  EXECUTOR_READY: boolean;
  COMPUTER_USE_READY: boolean;
  VISION_READY: boolean;
  READY_DEGRADED: boolean;
  RECONNECTING: boolean;
  NEEDS_OWNER_ACTION: boolean;
}

export interface VerifiedBrainProfile {
  provider: string;
  model: string;
  modalUrl?: string;
  modalVoiceUrl?: string;
  voiceMode?: string;
  verifiedAt: number;
}

export interface BootReadinessSnapshot {
  flags: BootReadinessFlags;
  stage: "idle" | "booting" | "ready_degraded" | "ready_full" | "needs_owner_action";
  activeBrainModel: string;
  activeVoiceEngine: string;
  lastVerifiedBrainProfile: VerifiedBrainProfile | null;
  ownerActionReason: string | null;
  resumeSummary: string;
  hasResumableWork: boolean;
  updatedAt: number;
}

const VERIFIED_PROFILE_KEY = "jarvis.lastVerifiedBrainProfile.v1";

let memVerifiedProfile: VerifiedBrainProfile | null = null;
const listeners = new Set<(snap: BootReadinessSnapshot) => void>();

function makeInitialSnapshot(): BootReadinessSnapshot {
  return {
    flags: {
      CONVERSATION_READY: false,
      VOICE_READY: false,
      BRAIN_WARMING_UP: false,
      BRAIN_READY: false,
      EXECUTOR_READY: true,
      COMPUTER_USE_READY: false,
      VISION_READY: false,
      READY_DEGRADED: false,
      RECONNECTING: false,
      NEEDS_OWNER_ACTION: false,
    },
    stage: "idle",
    activeBrainModel: store.settings.model || "auto",
    activeVoiceEngine: resolveVoiceEngine(store.settings),
    lastVerifiedBrainProfile: null,
    ownerActionReason: null,
    resumeSummary: "",
    hasResumableWork: false,
    updatedAt: 0,
  };
}

let bootState: BootReadinessSnapshot = makeInitialSnapshot();

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

export function loadLastVerifiedBrainProfile(): VerifiedBrainProfile | null {
  if (memVerifiedProfile) return memVerifiedProfile;
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(VERIFIED_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VerifiedBrainProfile> | null;
    if (!parsed || !parsed.provider || !parsed.model) return null;
    memVerifiedProfile = {
      provider: String(parsed.provider),
      model: String(parsed.model),
      ...(parsed.modalUrl ? { modalUrl: String(parsed.modalUrl) } : {}),
      ...(parsed.modalVoiceUrl ? { modalVoiceUrl: String(parsed.modalVoiceUrl) } : {}),
      ...(parsed.voiceMode ? { voiceMode: String(parsed.voiceMode) } : {}),
      verifiedAt: Number(parsed.verifiedAt || Date.now()),
    };
    return memVerifiedProfile;
  } catch {
    return null;
  }
}

export function saveVerifiedBrainProfile(profile: Omit<VerifiedBrainProfile, "verifiedAt"> & { verifiedAt?: number }): VerifiedBrainProfile {
  const saved: VerifiedBrainProfile = {
    ...profile,
    verifiedAt: profile.verifiedAt ?? Date.now(),
  };
  memVerifiedProfile = saved;
  if (hasLocalStorage()) {
    try {
      localStorage.setItem(VERIFIED_PROFILE_KEY, JSON.stringify(saved));
    } catch {
      /* ignore storage errors */
    }
  }
  bootState = {
    ...bootState,
    lastVerifiedBrainProfile: saved,
    updatedAt: Date.now(),
  };
  emitBootState();
  return saved;
}

function emitBootState(): void {
  const snap = getBootReadinessSnapshot();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* ignore listener errors */
    }
  }
}

function updateBootFlags(
  patchFlags: Partial<BootReadinessFlags>,
  extra: Partial<Omit<BootReadinessSnapshot, "flags">> = {},
): BootReadinessSnapshot {
  const flags: BootReadinessFlags = { ...bootState.flags, ...patchFlags };
  let stage: BootReadinessSnapshot["stage"] = extra.stage || bootState.stage;
  if (!extra.stage) {
    if (flags.NEEDS_OWNER_ACTION && !flags.CONVERSATION_READY) stage = "needs_owner_action";
    else if (flags.BRAIN_READY && !flags.READY_DEGRADED) stage = "ready_full";
    else if (flags.CONVERSATION_READY) stage = "ready_degraded";
  }
  bootState = {
    ...bootState,
    ...extra,
    flags,
    stage,
    updatedAt: Date.now(),
  };
  emitBootState();
  return getBootReadinessSnapshot();
}

export function getBootReadinessSnapshot(): BootReadinessSnapshot {
  return {
    ...bootState,
    flags: { ...bootState.flags },
  };
}

export function subscribeBootReadiness(cb: (snap: BootReadinessSnapshot) => void): () => void {
  listeners.add(cb);
  cb(getBootReadinessSnapshot());
  return () => {
    listeners.delete(cb);
  };
}

function detectImmediateFallbackBrainAvailable(): boolean {
  const s = store.settings;
  return Boolean(
    primaryKey("gemini") ||
      primaryKey("groq") ||
      primaryKey("cerebras") ||
      primaryKey("mistral") ||
      primaryKey("anthropic") ||
      primaryKey("openrouter") ||
      primaryKey("xai") ||
      s.ollamaUrl?.trim() ||
      s.zeroKeyCloudEnabled,
  );
}

function detectVisionCapability(): boolean {
  const s = store.settings;
  const m = String(s.model || "").toLowerCase();
  if (/vision|vl|pixtral|gemini|gpt-4|claude-3|claude-4|llama-4/i.test(m)) return true;
  return Boolean(primaryKey("gemini") || primaryKey("anthropic") || primaryKey("xai") || primaryKey("openrouter"));
}

/**
 * Jeśli bieżące ustawienia nie mają adresu Modal, a istnieje zweryfikowany profil z poprzedniej
 * sprawnej sesji, delikatnie go przywraca (bez nadpisywania jawnego wyboru użytkownika).
 */
export function restoreLastVerifiedProfileIfMissing(): boolean {
  const saved = loadLastVerifiedBrainProfile();
  if (!saved) return false;
  const s = store.settings;
  const patch: Record<string, unknown> = {};
  if (!s.modalUrl?.trim() && saved.modalUrl && isModalServerlessUrl(saved.modalUrl)) {
    patch.modalUrl = saved.modalUrl;
  }
  if (!s.modalVoiceUrl?.trim() && saved.modalVoiceUrl && isModalServerlessUrl(saved.modalVoiceUrl)) {
    patch.modalVoiceUrl = saved.modalVoiceUrl;
  }
  if ((s.provider === "auto" || s.provider === "modal") && (!s.model || s.model === "auto") && saved.model) {
    patch.model = saved.model;
  }
  if (Object.keys(patch).length > 0) {
    store.setSettings(patch as Partial<typeof store.settings>);
    return true;
  }
  return false;
}

export async function runAlwaysReadyBoot(opts: {
  skipDoctor?: boolean;
  skipEngineProbe?: boolean;
  awaitModalWake?: boolean;
  wakeModalFn?: () => Promise<ModalRuntimeStatus>;
} = {}): Promise<BootReadinessSnapshot> {
  const prevVerified = loadLastVerifiedBrainProfile();
  restoreLastVerifiedProfileIfMissing();

  const hasModalBrain = isModalServerlessUrl(store.settings.modalUrl);
  const hasModalVoice = isModalServerlessUrl(store.settings.modalVoiceUrl);
  const modalConfigured = store.settings.provider === "modal" && (hasModalBrain || hasModalVoice);
  const fallbackAvailable = detectImmediateFallbackBrainAvailable();
  const desktopHost = isDesktop();
  const allowBootGpuWake = isCloudGpuAutoWakeAllowed("boot", store.settings);

  updateBootFlags(
    {
      CONVERSATION_READY: fallbackAvailable || getModalStatus().state === "online",
      VOICE_READY: Boolean(
        hasModalVoice ||
          store.settings.speak ||
          primaryKey("gemini") ||
          primaryKey("groq"),
      ),
      BRAIN_WARMING_UP: modalConfigured && allowBootGpuWake && getModalStatus().state !== "online",
      BRAIN_READY: !modalConfigured ? fallbackAvailable : getModalStatus().state === "online" || (!allowBootGpuWake && fallbackAvailable),
      EXECUTOR_READY: true,
      COMPUTER_USE_READY: desktopHost,
      VISION_READY: detectVisionCapability(),
      READY_DEGRADED: modalConfigured && getModalStatus().state !== "online" && fallbackAvailable,
      RECONNECTING: false,
      NEEDS_OWNER_ACTION: !modalConfigured && !fallbackAvailable,
    },
    {
      stage: modalConfigured && !allowBootGpuWake && getModalStatus().state !== "online" && fallbackAvailable ? "ready_degraded" : "booting",
      activeBrainModel: store.settings.model || "auto",
      activeVoiceEngine: resolveVoiceEngine(store.settings),
      lastVerifiedBrainProfile: prevVerified,
      ownerActionReason: !modalConfigured && !fallbackAvailable
        ? "Brak skonfigurowanego silnika AI — wklej link Modal lub klucz API w Ustawieniach."
        : null,
    },
  );

  // 1) Szybka samonaprawa startowa (< 450 ms)
  if (!opts.skipDoctor) {
    await runSystemDoctor().catch(() => null);
  }

  // 2) Wczytaj skrót wczorajszej / niedokończonej pracy
  const resume = await buildResumeWorkBriefing().catch(() => ({
    hasWorkToResume: false,
    summaryText: "",
    activeObjective: "",
    completedCount: 0,
    unfinishedCount: 0,
    unfinishedSteps: [],
    resumableGoalTitles: [],
  }));

  updateBootFlags(
    {},
    {
      resumeSummary: resume.summaryText,
      hasResumableWork: resume.hasWorkToResume,
    },
  );

  // 3) Odśwież stan zarządzanych silników (nieblokujące przy starcie UI)
  if (!opts.skipEngineProbe) {
    void refreshAllEnginesStatus(1500).catch(() => {});
  }

  // 4) Jeśli Modal skonfigurowany i polityka na to pozwala -> wybudź asynchronicznie w tle
  if (modalConfigured && (allowBootGpuWake || getModalStatus().state === "online")) {
    if (!allowBootGpuWake && getModalStatus().state === "online") {
      return updateBootFlags(
        {
          CONVERSATION_READY: true,
          BRAIN_WARMING_UP: false,
          BRAIN_READY: true,
          READY_DEGRADED: false,
          NEEDS_OWNER_ACTION: false,
        },
        {
          stage: "ready_full",
          activeBrainModel: getModalStatus().activeModel || store.settings.model || "auto",
          ownerActionReason: null,
        },
      );
    }
    const costDecision = evaluateProviderCostAllowance("modal");
    if (!costDecision.allowed) {
      return updateBootFlags(
        {
          BRAIN_WARMING_UP: false,
          BRAIN_READY: false,
          READY_DEGRADED: fallbackAvailable,
          NEEDS_OWNER_ACTION: true,
        },
        {
          ownerActionReason: costDecision.reason || "Kredyty Modal zostały wyczerpane.",
          stage: fallbackAvailable ? "ready_degraded" : "needs_owner_action",
        },
      );
    }

    const doWake = opts.wakeModalFn || (() => startModalWakeInBackground());
    const wakePromise = doWake()
      .then((st) => {
        if (st.authError) {
          return updateBootFlags(
            {
              BRAIN_WARMING_UP: false,
              BRAIN_READY: false,
              READY_DEGRADED: fallbackAvailable,
              NEEDS_OWNER_ACTION: true,
            },
            {
              ownerActionReason: st.message || "Błąd uwierzytelnienia Modal (HTTP 401/403).",
              stage: fallbackAvailable ? "ready_degraded" : "needs_owner_action",
            },
          );
        }
        if (st.state === "online") {
          const verifiedModel = st.activeModel || store.settings.model || "auto";
          saveVerifiedBrainProfile({
            provider: "modal",
            model: verifiedModel,
            modalUrl: store.settings.modalUrl,
            modalVoiceUrl: store.settings.modalVoiceUrl,
            voiceMode: resolveVoiceEngine(store.settings),
          });
          return updateBootFlags(
            {
              CONVERSATION_READY: true,
              VOICE_READY: st.voiceOnline || bootState.flags.VOICE_READY,
              BRAIN_WARMING_UP: false,
              BRAIN_READY: true,
              READY_DEGRADED: false,
              NEEDS_OWNER_ACTION: false,
              VISION_READY: detectVisionCapability(),
            },
            {
              stage: "ready_full",
              activeBrainModel: verifiedModel,
              activeVoiceEngine: st.voiceOnline ? "modal" : resolveVoiceEngine(store.settings),
              ownerActionReason: null,
            },
          );
        }
        return updateBootFlags(
          {
            BRAIN_WARMING_UP: false,
            BRAIN_READY: false,
            CONVERSATION_READY: fallbackAvailable,
            READY_DEGRADED: fallbackAvailable,
            RECONNECTING: true,
          },
          {
            stage: fallbackAvailable ? "ready_degraded" : "booting",
          },
        );
      })
      .catch(() =>
        updateBootFlags(
          {
            BRAIN_WARMING_UP: false,
            READY_DEGRADED: fallbackAvailable,
            RECONNECTING: true,
          },
          { stage: fallbackAvailable ? "ready_degraded" : "needs_owner_action" },
        ),
      );

    if (opts.awaitModalWake) {
      return await wakePromise;
    }
    return getBootReadinessSnapshot();
  }

  if (modalConfigured && !allowBootGpuWake) {
    return updateBootFlags(
      {
        CONVERSATION_READY: fallbackAvailable,
        BRAIN_READY: fallbackAvailable,
        BRAIN_WARMING_UP: false,
        READY_DEGRADED: fallbackAvailable,
        NEEDS_OWNER_ACTION: !fallbackAvailable,
      },
      {
        stage: fallbackAvailable ? "ready_degraded" : "needs_owner_action",
        ownerActionReason:
          getCloudGpuWakePolicy(store.settings) === "manual"
            ? "Modal GPU działa w trybie Ręcznie — kliknij Uruchom GPU w panelu modeli lub używaj szybkiego AI."
            : "Modal GPU czeka na ciężkie zadanie (tryb Tylko ciężkie).",
      },
    );
  }

  return updateBootFlags(
    {
      CONVERSATION_READY: fallbackAvailable,
      BRAIN_READY: fallbackAvailable,
      BRAIN_WARMING_UP: false,
      READY_DEGRADED: false,
      NEEDS_OWNER_ACTION: !fallbackAvailable,
    },
    {
      stage: fallbackAvailable ? "ready_full" : "needs_owner_action",
    },
  );
}

export function resetBootCoordinatorForTests(): void {
  memVerifiedProfile = null;
  bootState = makeInitialSnapshot();
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(VERIFIED_PROFILE_KEY);
    } catch {
      /* ignore */
    }
  }
}
