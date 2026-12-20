/**
 * JARVIS Staged Readiness Gate & Feature Lock Engine
 *
 * Zasada nadrzędna:
 *  1. Użytkownik NIGDY nie trafia do niedziałającego czatu ani nie klika w niepodpięte moduły,
 *     które rzucają niezrozumiałe błędy techniczne ("błędy o znaczeniu X").
 *  2. Odblokowanie czatu i modułów AI następuje po przejściu 4 jawnych etapów:
 *     Etap 1 (Sieć) -> Etap 2 (Silnik AI) -> Etap 3 (Prawdziwy test odpowiedzi na żywo) -> Etap 4 (Gotowy).
 *  3. Zero ręcznego wpisywania kluczy API w głównym przepływie: 1 klik włącza i weryfikuje wbudowane AI
 *     albo automatycznie budzi sparowany serwer GPU (Modal 72B / Google Colab / komputer QR).
 *
 * 100% ES2019 / Chrome 79 (Samsung S9) safe — bez lookbehind i bez \p{...}.
 */

import { store } from "./store";
import { hasUsableBrain, isColabModalEndpoint, resolveProvider, testProvider } from "./brain";
import {
  getCloudGpuWakePolicy,
  getModalStatus,
  isCloudGpuAutoWakeAllowed,
  isModalServerlessUrl,
  startModalWakeInBackground,
  subscribeModalStatus,
  type ModalRuntimeStatus,
} from "./modalControl";
import { checkActiveColabHealth, getColabStatus, subscribeColabStatus, type ColabRuntimeStatus } from "./colabConnect";
import { getColabAutoState, hasColabApiCredentials, startAndConnectColabAuto, subscribeColabAutoState, type ColabAutoState } from "./colabAutoLauncher";
import { enableBuiltInZeroKeyCloudMode } from "./autoSetup";
import { detectOllama } from "./privateMode";
import { isDesktop } from "./desktop";
import { fetchTimeout } from "./http";
import { webllmReady, webllmSupported } from "./webllm";
import { orderedKeys } from "./keys";
import { PROVIDERS } from "./providers/registry";
import type { ProviderId } from "./providers/types";
import { markKeyBillingQuarantine, markKeyInvalidAuth } from "./credentialVault";

export type ReadinessStage =
  | "offline"
  | "unconfigured"
  | "waking"
  | "verifying"
  | "action_needed"
  | "ready";

export type StepState = "ok" | "active" | "blocked" | "pending";

export interface ReadinessStepItem {
  num: 1 | 2 | 3 | 4;
  id: "network" | "engine" | "live_check" | "ready";
  title: string;
  detail: string;
  state: StepState;
}

export interface ReadinessSnapshot {
  stage: ReadinessStage;
  isChatUnlocked: boolean;
  headline: string;
  explanation: string;
  engineLabel: string;
  progressPct: number;
  steps: ReadinessStepItem[];
  canSwitchToInstantAi: boolean;
  canRetryWake: boolean;
  busy: boolean;
  lastVerifiedAt: number | null;
}

export interface FeatureGateVerdict {
  id: string;
  locked: boolean;
  badge: string;
  reason: string;
}

const VERIFY_TTL_MS = 15 * 60 * 1000;

interface VerificationRecord {
  signature: string;
  ok: boolean;
  verifiedAt: number;
  latencyMs: number;
  humanProblem?: string;
}

let verification: VerificationRecord | null = null;
let verifyingInFlight: Promise<boolean> | null = null;
let verifyingSig = "";
let listenersWired = false;
const subs = new Set<(snap: ReadinessSnapshot) => void>();

function isBrowserOnline(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") return true;
  return navigator.onLine;
}

function hasCameraSupport(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");
}

function hasForgeBackend(): boolean {
  if (isDesktop()) return true;
  const s = store.settings as unknown as Record<string, unknown>;
  const forgeUrl = typeof s.forgeUrl === "string" ? s.forgeUrl.trim() : "";
  return Boolean(forgeUrl && !/^https?:\/\/(?:127\.0\.0\.1|localhost)\b/i.test(forgeUrl));
}

/** Sygnatura aktywnej konfiguracji silnika AI — zmiana silnika unieważnia poprzedni test gotowości. */
export function activeEngineSignature(s = store.settings): string {
  const resolved = resolveProvider();
  if (!resolved) {
    if (s.ollamaUrl?.trim()) return `ollama::${s.ollamaUrl.trim()}`;
    if (s.webllmEnabled) return `webllm::${s.webllmModel || "default"}`;
    return "none";
  }
  if (resolved.provider === "modal") {
    return `modal::${(s.modalUrl || s.proxyUrl || "").trim()}::${resolved.model}`;
  }
  if (resolved.provider === "openrouter" && resolved.apiKey === "__jarvis_zero_key__") {
    return "builtin::zero-key-cloud";
  }
  return `${resolved.provider}::${resolved.model}::${resolved.apiKey ? "has-cred" : "no-cred"}`;
}

/** Nazwa aktywnego silnika po polsku, bez technicznego żargonu. */
export function describeEngineForHuman(s = store.settings): string {
  const resolved = resolveProvider();
  if (resolved) {
    if (resolved.provider === "modal" && isModalServerlessUrl(s.modalUrl)) {
      return "Chmura JARVIS GPU (Modal 72B)";
    }
    if (resolved.provider === "modal" && isColabModalEndpoint(s.modalUrl)) {
      return "Serwer Google Colab GPU";
    }
    if (resolved.provider === "openrouter" && resolved.apiKey === "__jarvis_zero_key__") {
      return "Wbudowane AI JARVIS (bez kluczy)";
    }
    if (resolved.provider === "ollama") return "Lokalny serwer na komputerze";
    if (resolved.provider === "webllm") return "Lokalny model w telefonie";
    if (resolved.provider === "gemini") return "Chmura Google Gemini";
    if (resolved.provider === "groq") return "Chmura Groq";
    if (resolved.provider === "anthropic") return "Chmura Claude";
    return "Chmura AI";
  }
  if (s.ollamaUrl?.trim()) return "Lokalny serwer na komputerze";
  if (s.webllmEnabled) return "Lokalny model w telefonie";
  return "Nie uruchomiono";
}

/**
 * Zamienia dowolny surowy błąd sieciowy / HTTP / JSON / systemowy na proste,
 * jednozdaniowe wyjaśnienie po polsku (ZERO kodów 401/503, ZERO nazw bibliotek, ZERO "kluczy API").
 */
export function toPlainPolishIssue(raw: unknown): string {
  const text = String(raw instanceof Error ? raw.message : raw || "").trim();
  if (!text) return "Połączenie z silnikiem AI zostało przerwane — kliknij poniżej, aby wznowić.";

  if (/offline|failed to fetch|load failed|networkerror|network request failed|err_internet|econnrefused|enotfound/i.test(text)) {
    return "Nie udało się połączyć z serwerem AI — sprawdź internet albo przełącz jednym kliknięciem na wbudowane AI.";
  }
  if (/\b(401|403)\b|unauthorized|forbidden|invalid.*key|bł[ąa]d autoryzacji|nieprawidłow.*klucz/i.test(text)) {
    return "Serwer odrzucił dostęp (wygasłe parowanie) — kliknij poniżej, aby od razu włączyć wbudowane AI albo sparować ponownie.";
  }
  if (/\b402\b|insufficient|billing|brak [śs]rodk|saldo|budget|bud[żz]et/i.test(text)) {
    return "Limit wybranego serwera został wyczerpany — przełącz jednym kliknięciem na darmowe wbudowane AI.";
  }
  if (/\b429\b|rate.?limit|quota|too many requests|za du[żz]o zapyta/i.test(text)) {
    return "Serwer jest chwilowo przeciążony — odczekaj chwilę albo przełącz jednym kliknięciem na drugi silnik.";
  }
  if (/\b(500|502|503|504|520|522|524|530)\b|bad gateway|service unavailable|zimny start|cold.?start|timeout|aborted|przekroczono czas/i.test(text)) {
    return "Serwer w chmurze jeszcze się uruchamia lub chwilowo nie odpowiedział — możesz poczekać na wybudzenie albo włączyć szybkie wbudowane AI.";
  }
  if (/webgpu|webllm/i.test(text)) {
    return "Ten telefon nie obsługuje ciężkiego modelu w pamięci karty graficznej — kliknij poniżej, aby włączyć lekkie wbudowane AI w chmurze.";
  }
  if (/brak skonfigurowanego dostawcy|brak klucza|skonfiguruj dostawc|wprowadź klucz/i.test(text)) {
    return "Mózg AI nie jest jeszcze włączony — kliknij przycisk uruchomienia powyżej.";
  }

  // Usuń surowe kody, nawiasy JSON, adresy URL i angielskie śmieci techniczne
  const cleaned = text
    .replace(/^⚠\s*/, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\{[\s\S]*\}/g, "")
    .replace(/\b(?:HTTP|Error|TypeError|SyntaxError|DOMException|Status)\b[:\s-]*/gi, "")
    .replace(/\(\d{3}\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!cleaned || cleaned.length < 6 || /^[a-z0-9_.:/-]+$/i.test(cleaned)) {
    return "Silnik AI chwilowo nie odpowiedział — kliknij poniżej, aby przywrócić gotowość.";
  }
  return cleaned.length > 180 ? `${cleaned.slice(0, 177)}…` : cleaned;
}

function isBootingColab(st: ColabAutoState): boolean {
  return (
    st.phase === "checking" ||
    st.phase === "authenticating" ||
    st.phase === "allocating_gpu" ||
    st.phase === "booting_server" ||
    st.phase === "waiting_tunnel" ||
    st.phase === "connecting"
  );
}

/** Wylicz deterministyczną migawkę 4 etapów gotowości z aktualnego stanu aplikacji. */
export function computeReadinessSnapshot(opts?: {
  online?: boolean;
  modal?: ModalRuntimeStatus;
  colab?: ColabRuntimeStatus;
  colabAuto?: ColabAutoState;
  now?: number;
}): ReadinessSnapshot {
  const now = opts?.now ?? Date.now();
  const online = opts?.online ?? isBrowserOnline();
  const s = store.settings;
  const modal = opts?.modal ?? getModalStatus();
  const colab = opts?.colab ?? getColabStatus();
  const colabAuto = opts?.colabAuto ?? getColabAutoState();

  const sig = activeEngineSignature(s);
  const engineConfigured = hasUsableBrain(s);
  const engineLabel = describeEngineForHuman(s);
  const isLocalEngine =
    (s.provider === "ollama" && Boolean(s.ollamaUrl?.trim())) ||
    (s.provider === "webllm" && s.webllmEnabled && webllmSupported());

  // --- ETAP 1: Sieć (dla silników chmurowych) ---
  if (!online && !isLocalEngine) {
    return {
      stage: "offline",
      isChatUnlocked: false,
      headline: "Brak połączenia z internetem",
      explanation: "Włącz Wi-Fi lub dane komórkowe. Czat i funkcje chmurowe odblokują się automatycznie po powrocie zasięgu (zadania i notatki działają offline).",
      engineLabel,
      progressPct: 15,
      steps: [
        { num: 1, id: "network", title: "Połączenie z internetem", detail: "Brak zasięgu Wi-Fi / LTE", state: "blocked" },
        { num: 2, id: "engine", title: "Silnik AI", detail: engineConfigured ? engineLabel : "Oczekuje", state: engineConfigured ? "ok" : "pending" },
        { num: 3, id: "live_check", title: "Sprawdzenie odpowiedzi", detail: "Czeka na internet", state: "pending" },
        { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Zablokowane do czasu połączenia", state: "pending" },
      ],
      canSwitchToInstantAi: false,
      canRetryWake: false,
      busy: false,
      lastVerifiedAt: null,
    };
  }

  // --- ETAP 2: Czy jakikolwiek silnik AI został włączony? ---
  if (!engineConfigured) {
    // Może w tym momencie Colab właśnie sam startuje w tle?
    if (isBootingColab(colabAuto)) {
      const pct = Math.max(18, Math.min(95, colabAuto.pct || 25));
      return {
        stage: "waking",
        isChatUnlocked: false,
        headline: `Uruchamiam serwer GPU (${pct}%)…`,
        explanation: colabAuto.message || "Przygotowuję chmurę GPU w tle. Czat otworzy się sam, gdy tylko model odpowie.",
        engineLabel: "Serwer Google Colab GPU",
        progressPct: pct,
        steps: [
          { num: 1, id: "network", title: "Połączenie z internetem", detail: "Aktywne", state: "ok" },
          { num: 2, id: "engine", title: "Silnik AI", detail: "Serwer Google Colab GPU", state: "ok" },
          { num: 3, id: "live_check", title: "Budzenie i test serwera", detail: `${colabAuto.message || "Start maszyny…"} (${pct}%)`, state: "active" },
          { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Odblokuje się automatycznie", state: "pending" },
        ],
        canSwitchToInstantAi: true,
        canRetryWake: false,
        busy: true,
        lastVerifiedAt: null,
      };
    }

    return {
      stage: "unconfigured",
      isChatUnlocked: false,
      headline: "Uruchom mózg JARVIS-a jednym kliknięciem",
      explanation: "Czat i narzędzia AI są celowo zablokowane, dopóki silnik nie jest gotowy — zero wpisywania kluczy API i zero niedziałających ekranów.",
      engineLabel: "Nie uruchomiono",
      progressPct: 25,
      steps: [
        { num: 1, id: "network", title: "Połączenie z siecią", detail: "Aktywne", state: "ok" },
        { num: 2, id: "engine", title: "Włączenie silnika AI", detail: "Kliknij przycisk poniżej (1 klik, bez kluczy)", state: "blocked" },
        { num: 3, id: "live_check", title: "Test odpowiedzi na żywo", detail: "Wykona się automatycznie", state: "pending" },
        { num: 4, id: "ready", title: "Odblokowanie czatu i funkcji", detail: "Po potwierdzeniu gotowości", state: "pending" },
      ],
      canSwitchToInstantAi: true,
      canRetryWake: false,
      busy: false,
      lastVerifiedAt: null,
    };
  }

  // --- ETAP 3: Specjalna ścieżka dla Modal GPU i Google Colab GPU ---
  const resolved = resolveProvider();
  const usingModalServerless = resolved?.provider === "modal" && isModalServerlessUrl(s.modalUrl);
  const usingColab = resolved?.provider === "modal" && isColabModalEndpoint(s.modalUrl);

  if (usingModalServerless) {
    if (modal.state === "online") {
      return buildReadySnapshot(engineLabel, modal.latencyMs ? `Odpowiada (${modal.latencyMs} ms)` : "Serwer GPU aktywny", now);
    }
    if (modal.state === "waking") {
      const pct = Math.max(15, Math.min(96, modal.pct || 25));
      return {
        stage: "waking",
        isChatUnlocked: false,
        headline: `Budzę serwer Modal 72B (${pct}%)…`,
        explanation: "Serwer wstaje ze snu ($0). Czat i rozmowa na żywo odblokują się same w sekundzie, gdy model będzie gotowy. Możesz wyjść z aplikacji — dokończę w tle.",
        engineLabel,
        progressPct: pct,
        steps: [
          { num: 1, id: "network", title: "Połączenie z siecią", detail: "Aktywne", state: "ok" },
          { num: 2, id: "engine", title: "Silnik AI", detail: engineLabel, state: "ok" },
          { num: 3, id: "live_check", title: "Budzenie serwera GPU", detail: modal.message || `Ładowanie modelu (${pct}%)…`, state: "active" },
          { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Odblokuje się automatycznie", state: "pending" },
        ],
        canSwitchToInstantAi: true,
        canRetryWake: false,
        busy: true,
        lastVerifiedAt: null,
      };
    }
    if (modal.state === "error") {
      const problem = toPlainPolishIssue(modal.message || (modal.authError ? "401" : "Serwer Modal nie odpowiedział"));
      return buildActionNeededSnapshot(engineLabel, problem, true);
    }
    if (!isCloudGpuAutoWakeAllowed("readiness", s)) {
      return buildActionNeededSnapshot(
        engineLabel,
        getCloudGpuWakePolicy(s) === "manual"
          ? "Modal GPU jest uśpiony (tryb Ręcznie · $0) — kliknij Uruchom lub wybierz szybki model w chmurze."
          : "Modal GPU czeka na ciężkie zadanie — przełącz na szybki model lub uruchom GPU ręcznie.",
        true,
      );
    }
    // Stan "sleeping" lub "unconfigured" przed pierwszym pingiem — trzeba wybudzić!
    return {
      stage: "waking",
      isChatUnlocked: false,
      headline: "Serwer Modal 72B jest uśpiony — budzę…",
      explanation: "Łączę z chmurą GPU i sprawdzam gotowość. Czat otworzy się od razu po odpowiedzi serwera.",
      engineLabel,
      progressPct: 18,
      steps: [
        { num: 1, id: "network", title: "Połączenie z siecią", detail: "Aktywne", state: "ok" },
        { num: 2, id: "engine", title: "Silnik AI", detail: engineLabel, state: "ok" },
        { num: 3, id: "live_check", title: "Wybudzanie serwera GPU", detail: "Wysyłam sygnał startowy…", state: "active" },
        { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Odblokuje się automatycznie", state: "pending" },
      ],
      canSwitchToInstantAi: true,
      canRetryWake: true,
      busy: true,
      lastVerifiedAt: null,
    };
  }

  if (usingColab) {
    if (colab.state === "online") {
      return buildReadySnapshot(engineLabel, colab.gpu ? `Połączono (${colab.gpu})` : "Serwer GPU aktywny", now);
    }
    if (isBootingColab(colabAuto) || colab.state === "checking") {
      const pct = Math.max(15, Math.min(95, colabAuto.pct || 30));
      return {
        stage: "waking",
        isChatUnlocked: false,
        headline: `Uruchamiam Google Colab GPU (${pct}%)…`,
        explanation: colabAuto.message || "Sprawdzam połączenie z serwerem Google Colab. Czat otworzy się sam po potwierdzeniu odpowiedzi.",
        engineLabel,
        progressPct: pct,
        steps: [
          { num: 1, id: "network", title: "Połączenie z siecią", detail: "Aktywne", state: "ok" },
          { num: 2, id: "engine", title: "Silnik AI", detail: engineLabel, state: "ok" },
          { num: 3, id: "live_check", title: "Start serwera GPU", detail: colabAuto.message || "Łączenie…", state: "active" },
          { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Odblokuje się automatycznie", state: "pending" },
        ],
        canSwitchToInstantAi: true,
        canRetryWake: false,
        busy: true,
        lastVerifiedAt: null,
      };
    }
    if (
      colab.state === "offline" ||
      colab.state === "disconnected" && !isCloudGpuAutoWakeAllowed("readiness", s) ||
      (colab.state === "disconnected" && verification && verification.signature === sig && !verification.ok)
    ) {
      return buildActionNeededSnapshot(
        engineLabel,
        !isCloudGpuAutoWakeAllowed("readiness", s)
          ? "Google Colab GPU jest zatrzymany (tryb Ręcznie) — uruchom go przyciskiem poniżej lub wybierz model chmurowy/lokalny."
          : "Sesja Google Colab jest obecnie wyłączona — uruchom ją ponownie albo przełącz jednym kliknięciem na wbudowane AI.",
        hasColabApiCredentials(),
      );
    }
  }

  if (s.provider === "webllm" && s.webllmEnabled) {
    if (!webllmSupported()) {
      return buildActionNeededSnapshot(
        engineLabel,
        "Ten telefon nie wspiera lokalnego silnika GPU w przeglądarce — kliknij poniżej, aby włączyć lekkie wbudowane AI.",
        false,
      );
    }
    if (webllmReady()) {
      return buildReadySnapshot(engineLabel, "Model załadowany w pamięci urządzenia", now);
    }
  }

  // --- ETAP 3: Weryfikacja odpowiedzi pozostałych silników (Wbudowane AI / Gemini / Groq / Ollama) ---
  if (verification && verification.signature === sig) {
    if (verification.ok && now - verification.verifiedAt < VERIFY_TTL_MS) {
      return buildReadySnapshot(
        engineLabel,
        verification.latencyMs > 0 ? `Potwierdzono (${verification.latencyMs} ms)` : "Połączenie potwierdzone",
        verification.verifiedAt,
      );
    }
    if (!verification.ok) {
      return buildActionNeededSnapshot(
        engineLabel,
        verification.humanProblem || "Silnik AI nie odpowiedział na test gotowości.",
        true,
      );
    }
  }

  return {
    stage: "verifying",
    isChatUnlocked: false,
    headline: "Sprawdzam gotowość silnika AI…",
    explanation: "Wykonuję szybki test odpowiedzi, żeby mieć 100% pewności, że czat działa zanim zaczniesz pisać.",
    engineLabel,
    progressPct: 72,
    steps: [
      { num: 1, id: "network", title: "Połączenie z siecią", detail: online ? "Aktywne" : "Tryb lokalny", state: "ok" },
      { num: 2, id: "engine", title: "Silnik AI", detail: engineLabel, state: "ok" },
      { num: 3, id: "live_check", title: "Test odpowiedzi na żywo", detail: "Trwa sprawdzanie (1–3 s)…", state: "active" },
      { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Za chwilę się otworzy", state: "pending" },
    ],
    canSwitchToInstantAi: resolved?.apiKey !== "__jarvis_zero_key__",
    canRetryWake: false,
    busy: Boolean(verifyingInFlight),
    lastVerifiedAt: null,
  };
}

function buildReadySnapshot(engineLabel: string, liveDetail: string, verifiedAt: number): ReadinessSnapshot {
  return {
    stage: "ready",
    isChatUnlocked: true,
    headline: "JARVIS jest w pełni gotowy",
    explanation: `${engineLabel} odpowiada prawidłowo — możesz pisać i rozmawiać na żywo.`,
    engineLabel,
    progressPct: 100,
    steps: [
      { num: 1, id: "network", title: "Połączenie", detail: "Aktywne", state: "ok" },
      { num: 2, id: "engine", title: "Silnik AI", detail: engineLabel, state: "ok" },
      { num: 3, id: "live_check", title: "Test odpowiedzi", detail: liveDetail, state: "ok" },
      { num: 4, id: "ready", title: "Czat i funkcje odblokowane", detail: "Gotowe do użycia", state: "ok" },
    ],
    canSwitchToInstantAi: false,
    canRetryWake: false,
    busy: false,
    lastVerifiedAt: verifiedAt,
  };
}

function buildActionNeededSnapshot(engineLabel: string, humanProblem: string, canRetryWake: boolean): ReadinessSnapshot {
  const isAlreadyBuiltIn = activeEngineSignature() === "builtin::zero-key-cloud";
  return {
    stage: "action_needed",
    isChatUnlocked: false,
    headline: "Wymagane jedno kliknięcie przed rozmową",
    explanation: humanProblem,
    engineLabel,
    progressPct: 50,
    steps: [
      { num: 1, id: "network", title: "Połączenie z siecią", detail: "Aktywne", state: "ok" },
      { num: 2, id: "engine", title: "Silnik AI", detail: engineLabel, state: "ok" },
      { num: 3, id: "live_check", title: "Test odpowiedzi na żywo", detail: "Zatrzymany — wybierz opcję poniżej", state: "blocked" },
      { num: 4, id: "ready", title: "Gotowość czatu i rozmowy", detail: "Zablokowane do naprawy", state: "pending" },
    ],
    canSwitchToInstantAi: !isAlreadyBuiltIn,
    canRetryWake,
    busy: false,
    lastVerifiedAt: null,
  };
}

function notifySubscribers(): void {
  const snap = computeReadinessSnapshot();
  subs.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* ignore subscriber error */
    }
  });
}

function ensureGlobalListeners(): void {
  if (listenersWired) return;
  listenersWired = true;
  store.subscribe(() => {
    const sig = activeEngineSignature();
    if (verification && verification.signature !== sig) {
      verification = null;
    }
    notifySubscribers();
  });
  subscribeModalStatus(() => notifySubscribers());
  subscribeColabStatus(() => notifySubscribers());
  subscribeColabAutoState(() => notifySubscribers());
  if (typeof window !== "undefined") {
    window.addEventListener("online", () => {
      verification = null;
      notifySubscribers();
      void ensureBrainReadyAutomatically();
    });
    window.addEventListener("offline", () => notifySubscribers());
  }
}

export function subscribeReadiness(cb: (snap: ReadinessSnapshot) => void): () => void {
  ensureGlobalListeners();
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

/** Zgłoś niepowodzenie rozmowy w runtime, by czat od razu przeszedł w czytelny tryb naprawy zamiast "błędów X". */
export function markBrainRuntimeFailure(rawError: unknown): string {
  const human = toPlainPolishIssue(rawError);
  verification = {
    signature: activeEngineSignature(),
    ok: false,
    verifiedAt: Date.now(),
    latencyMs: 0,
    humanProblem: human,
  };
  notifySubscribers();
  return human;
}

/** Oznacz aktywny silnik jako świeżo potwierdzony (np. po udanej odpowiedzi czatu). */
export function markBrainVerifiedSuccess(latencyMs = 120): void {
  verification = {
    signature: activeEngineSignature(),
    ok: true,
    verifiedAt: Date.now(),
    latencyMs: Math.max(1, Math.round(latencyMs)),
  };
  notifySubscribers();
}

/**
 * Wykonaj PRAWDZIWY test odpowiedzi aktywnego silnika AI na żywo.
 * Dopiero po `true` bramka odblokowuje czat i moduły AI.
 */
export async function verifyActiveBrainLive(opts: { force?: boolean } = {}): Promise<boolean> {
  ensureGlobalListeners();
  const s = store.settings;
  const sig = activeEngineSignature(s);
  if (sig === "none") {
    notifySubscribers();
    return false;
  }

  if (!opts.force && verification && verification.signature === sig && verification.ok && Date.now() - verification.verifiedAt < VERIFY_TTL_MS) {
    notifySubscribers();
    return true;
  }

  if (verifyingInFlight && verifyingSig === sig && !opts.force) {
    return verifyingInFlight;
  }

  const resolved = resolveProvider();

  // 1) Modal Serverless GPU — użyj odpornego wielorundowego budzenia w tle (tylko gdy polityka zezwala lub force)
  if (resolved?.provider === "modal" && isModalServerlessUrl(s.modalUrl)) {
    const mSt = getModalStatus();
    if (mSt.state === "online") {
      markBrainVerifiedSuccess(mSt.latencyMs || 150);
      return true;
    }
    if (!opts.force && !isCloudGpuAutoWakeAllowed("readiness", s)) {
      notifySubscribers();
      return false;
    }
    notifySubscribers();
    const res = await startModalWakeInBackground();
    if (res.state === "online") {
      markBrainVerifiedSuccess(res.latencyMs || 200);
      return true;
    }
    notifySubscribers();
    return false;
  }

  // 2) Google Colab GPU
  if (resolved?.provider === "modal" && isColabModalEndpoint(s.modalUrl)) {
    const health = await checkActiveColabHealth(5000);
    if (health.state === "online") {
      markBrainVerifiedSuccess(health.latencyMs || 180);
      return true;
    }
    if (hasColabApiCredentials() && (opts.force || (isCloudGpuAutoWakeAllowed("readiness", s) && s.colabAutoStart === true))) {
      const boot = await startAndConnectColabAuto();
      if (boot.ok) {
        markBrainVerifiedSuccess(250);
        return true;
      }
    }
    notifySubscribers();
    return false;
  }

  // 3) Pozostałe silniki: Wbudowane AI bez kluczy / Ollama / Chmura
  verifyingSig = sig;
  const run = (async (): Promise<boolean> => {
    notifySubscribers();
    const t0 = Date.now();
    try {
      if (resolved?.provider === "openrouter" && resolved.apiKey === "__jarvis_zero_key__") {
        const res = await fetchTimeout(
          "https://text.pollinations.ai/openai",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              model: "openai",
              stream: false,
              max_tokens: 8,
              messages: [{ role: "user", content: "Odpowiedz jednym słowem: OK" }],
            }),
          },
          12_000,
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
        if (!data?.choices?.length) {
          throw new Error("Pusta odpowiedź serwera startowego.");
        }
        markBrainVerifiedSuccess(Date.now() - t0);
        return true;
      }

      if (s.ollamaUrl?.trim() && (!resolved || resolved.provider === "ollama")) {
        const det = await detectOllama(s.ollamaUrl.trim());
        if (det?.ok) {
          markBrainVerifiedSuccess(Date.now() - t0);
          return true;
        }
        throw new Error("Lokalny serwer na komputerze nie odpowiada.");
      }

      if (resolved && resolved.apiKey?.trim()) {
        const msg = await testProvider(resolved.provider, resolved.apiKey, resolved.model);
        if (msg.startsWith("✅")) {
          markBrainVerifiedSuccess(Date.now() - t0);
          return true;
        }
        const cleanedErr = msg.replace(/^❌\s*/, "");
        if (/402|403|kredyt|billing|nie ma dost[ęe]pu/i.test(cleanedErr)) {
          markKeyBillingQuarantine(resolved.provider, resolved.apiKey, /402/.test(cleanedErr) ? 402 : 403, cleanedErr);
        } else if (/401|nieprawid[łl]ow/i.test(cleanedErr)) {
          markKeyInvalidAuth(resolved.provider, resolved.apiKey, cleanedErr);
        }
        // Automatyczny failover bramki gotowości zanim wyświetlimy kłódkę w czacie
        const failoverCandidates: ProviderId[] = ["nvidia", "cohere", "gemini", "groq", "openrouter"];
        for (let i = 0; i < failoverCandidates.length; i++) {
          const candPid = failoverCandidates[i];
          if (candPid === resolved.provider) continue;
          const candKeys = orderedKeys(candPid);
          if (!candKeys.length) continue;
          const candModel = PROVIDERS[candPid]?.defaultModel || "";
          if (!candModel) continue;
          const candMsg = await testProvider(candPid, candKeys[0], candModel).catch(() => "");
          if (candMsg.startsWith("✅")) {
            store.setSettings({ provider: candPid, model: candModel });
            markBrainVerifiedSuccess(Date.now() - t0);
            return true;
          }
        }
        throw new Error(cleanedErr);
      }

      throw new Error("Mózg AI nie jest jeszcze włączony.");
    } catch (e) {
      markBrainRuntimeFailure(e);
      return false;
    } finally {
      if (verifyingSig === sig) {
        verifyingInFlight = null;
      }
      notifySubscribers();
    }
  })();

  verifyingInFlight = run;
  notifySubscribers();
  return run;
}

/**
 * 1 klik bez żadnych kluczy API i bez kont:
 * włącza wbudowane AI JARVIS, robi prawdziwy test połączenia na żywo i odblokowuje aplikację dopiero po sukcesie!
 */
export async function activateBuiltInAiOneClick(): Promise<{ ok: boolean; message: string }> {
  if (!isBrowserOnline()) {
    notifySubscribers();
    return { ok: false, message: "Włącz najpierw Wi-Fi lub dane komórkowe." };
  }
  enableBuiltInZeroKeyCloudMode();
  verification = null;
  notifySubscribers();
  const ok = await verifyActiveBrainLive({ force: true });
  return ok
    ? { ok: true, message: "✅ Gotowe! Wbudowane AI sprawdzone i odblokowane — możesz rozmawiać." }
    : { ok: false, message: "⚠ Serwer startowy chwilowo nie odpowiedział — spróbuj ponownie za moment." };
}

/** Automatyczne sprawdzenie / wybudzenie na starcie aplikacji (bez wpuszczania do zepsutego czatu). */
export async function ensureBrainReadyAutomatically(): Promise<boolean> {
  ensureGlobalListeners();
  if (!isBrowserOnline()) {
    notifySubscribers();
    return false;
  }
  if (!hasUsableBrain()) {
    if (hasColabApiCredentials() && isCloudGpuAutoWakeAllowed("boot", store.settings) && store.settings.colabAutoStart !== false) {
      void startAndConnectColabAuto();
    }
    notifySubscribers();
    return false;
  }
  return verifyActiveBrainLive();
}

// === Macierz blokady modułów (żadna niepodpięta funkcja nie udaje aktywnej!) ===

const OFFLINE_LOCAL_FEATURES = new Set([
  "tasks",
  "shoppinglist",
  "projects",
  "journal",
  "finance",
  "money",
  "profile",
  "memory",
  "history",
  "data",
  "update",
  "integrations",
  "guardian",
  "status",
  "audit",
  "costs",
  "notifications",
  "gadgets",
  "helpfaq",
  "admin",
  "command",
  "sent",
  "dual-cortex",
]);

const AI_REQUIRED_FEATURES = new Set([
  "live",
  "boss",
  "goal",
  "goalStatus",
  "mind",
  "soul",
  "flow",
  "galaxy",
  "growthDay",
  "candidates",
  "sales",
  "content",
  "ads",
  "brand",
  "web",
  "cards",
  "translator",
  "transcribe",
  "recall",
  "mail",
  "bargain",
  "wheretobuy",
]);

/** Pure/testable: oceń, czy konkretny moduł w Centrum / Topbar jest gotowy do otwarcia, czy zablokowany z jasnym powodem. */
export function evaluateFeatureGate(
  featureId: string,
  ctx?: {
    brainStage?: ReadinessStage;
    online?: boolean;
    desktop?: boolean;
    forgeAvailable?: boolean;
    cameraAvailable?: boolean;
  },
): FeatureGateVerdict {
  const brainStage = ctx?.brainStage ?? computeReadinessSnapshot().stage;
  const online = ctx?.online ?? isBrowserOnline();
  const desktop = ctx?.desktop ?? isDesktop();
  const forgeAvailable = ctx?.forgeAvailable ?? hasForgeBackend();
  const cameraAvailable = ctx?.cameraAvailable ?? hasCameraSupport();

  // 1) Moduły sprzętowe / zewnętrzne
  if (featureId === "screen" && !desktop) {
    return {
      id: featureId,
      locked: true,
      badge: "🔒 Tylko komputer",
      reason: "Podgląd pulpitu działa w aplikacji JARVIS na komputerze.",
    };
  }
  if (featureId === "antigravity") {
    if (!desktop) {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Tylko komputer",
        reason: "Antigravity K53 i sterowanie laptopem MCP działają w aplikacji JARVIS na komputerze Ubuntu/Linux.",
      };
    }
    return { id: featureId, locked: false, badge: "Gotowe", reason: "" };
  }
  if (featureId === "forge") {
    if (!forgeAvailable) {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Sparuj komputer",
        reason: "Jarvis Forge wymaga sparowanego komputera Ubuntu/PC (zeskanuj kod QR w Integracjach).",
      };
    }
    if (brainStage !== "ready") {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Czeka na AI",
        reason: "Odblokuje się automatycznie, gdy silnik AI przejdzie test gotowości.",
      };
    }
  }
  if (featureId === "hud") {
    if (!cameraAvailable) {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Brak kamery",
        reason: "To urządzenie nie udostępnia kamery.",
      };
    }
    if (brainStage !== "ready") {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Czeka na AI",
        reason: "Wizja z kamery odblokuje się, gdy silnik AI będzie gotowy.",
      };
    }
  }
  if (featureId === "studio") {
    if (!online && !store.settings.sdUrl?.trim()) {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Brak internetu",
        reason: "Generowanie obrazów wymaga połączenia z internetem.",
      };
    }
    return { id: featureId, locked: false, badge: "Gotowe", reason: "" };
  }
  if ((featureId === "bargain" || featureId === "wheretobuy") && !online) {
    return {
      id: featureId,
      locked: true,
      badge: "🔒 Brak internetu",
      reason: "Wyszukiwanie cen w sklepach wymaga połączenia z internetem.",
    };
  }

  // 2) Moduły w 100% lokalne — dostępne zawsze, nawet bez AI i bez internetu!
  if (OFFLINE_LOCAL_FEATURES.has(featureId)) {
    return { id: featureId, locked: false, badge: "Dostępne", reason: "" };
  }

  // 3) Moduły wymagające gotowego Mózgu AI
  if (AI_REQUIRED_FEATURES.has(featureId)) {
    if (brainStage === "ready") {
      return { id: featureId, locked: false, badge: "Gotowe", reason: "" };
    }
    if (brainStage === "waking" || brainStage === "verifying") {
      return {
        id: featureId,
        locked: true,
        badge: "⏳ Ładowanie AI…",
        reason: "Trwa uruchamianie i sprawdzanie silnika AI — moduł odblokuje się sam za chwilę.",
      };
    }
    if (brainStage === "offline") {
      return {
        id: featureId,
        locked: true,
        badge: "🔒 Brak sieci",
        reason: "Włącz internet, aby odblokować funkcje AI.",
      };
    }
    return {
      id: featureId,
      locked: true,
      badge: "🔒 Najpierw włącz AI",
      reason: "Najpierw uruchom silnik AI jednym kliknięciem na ekranie głównym.",
    };
  }

  return { id: featureId, locked: false, badge: "Gotowe", reason: "" };
}

/** Tylko dla testów jednostkowych. */
export function __resetReadinessForTests(): void {
  verification = null;
  verifyingInFlight = null;
  verifyingSig = "";
}
