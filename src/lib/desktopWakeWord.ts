/**
 * JARVIS 7.0 — Desktop Always-On Wake-Word („Hej Jarvis”)
 *
 * Uzupełnia Androidowy `src/lib/wakeword.ts` o pasywny nasłuch słowa-klucza w Electronie/przeglądarce.
 * - Rozpoznaje polskie i angielskie frazy („hej jarvis”, „hey jarvis”, „słuchaj jarvis”, „ok jarvis”, „dżarwis”).
 * - Automatycznie pauzuje podczas mówienia TTS (`isSpeaking()`) i aktywnej rozmowy Live (zero sprzężenia zwrotnego).
 * - Samorestartuje się z bezpiecznym cooldownem (min. 1.5 s), gdy Web Speech API cicho zakończy sesję.
 *
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode, zero replaceAll, zero at()).
 */
import { isSpeaking } from "./speakingState";
import { playSynapticCue } from "./omni/synapticSoundscape";

export interface WakeCommandResult {
  triggered: boolean;
  triggerPhrase: string;
  remainder: string;
}

export interface DesktopWakeState {
  enabled: boolean;
  listening: boolean;
  supported: boolean;
  pausedReason: string | null;
  lastTriggerAt: number;
  lastTranscript: string;
  error: string | null;
}

type WakeListener = (state: DesktopWakeState) => void;
type WakeTriggerHandler = (res: WakeCommandResult) => void;

const WAKE_RE = /^(?:.*\s)?(hej\s+jarvis|hey\s+jarvis|ok\s+jarvis|s[lł]uchaj\s+jarvis|d[zż]arwis(?:ie)?|jarvisie|jarvis)[,.!?:;\s]*(.*)$/i;

/**
 * Czysty parser frazy wybudzającej — 100% testowalny bez mikrofonu.
 */
export function extractWakeCommand(transcript: string): WakeCommandResult {
  const clean = String(transcript || "").replace(/\s+/g, " ").trim();
  if (!clean) return { triggered: false, triggerPhrase: "", remainder: "" };
  const m = WAKE_RE.exec(clean);
  if (!m) return { triggered: false, triggerPhrase: "", remainder: "" };
  const phrase = String(m[1] || "").trim().toLowerCase();
  const remainder = String(m[2] || "").replace(/^[,.:;!?\s]+/, "").trim();
  // Zapobiegaj fałszywemu wybudzeniu, gdy ktoś w środku długiego zdania tylko wymienił samo "jarvis" bez początku/komendy.
  if (phrase === "jarvis" && clean.length > 48 && !/^jarvis\b/i.test(clean)) {
    return { triggered: false, triggerPhrase: "", remainder: "" };
  }
  return { triggered: true, triggerPhrase: phrase, remainder };
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function getSpeechRecCtor(): (new () => SpeechRecLike) | null {
  try {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  } catch {
    return null;
  }
}

let recognition: SpeechRecLike | null = null;
let restartTimer: ReturnType<typeof setTimeout> | null = null;
let triggerHandler: WakeTriggerHandler | null = null;
let externalPauseCheck: (() => boolean) | null = null;
const listeners = new Set<WakeListener>();

let state: DesktopWakeState = {
  enabled: false,
  listening: false,
  supported: Boolean(getSpeechRecCtor()),
  pausedReason: null,
  lastTriggerAt: 0,
  lastTranscript: "",
  error: null,
};

function emit(): void {
  const snap = getDesktopWakeState();
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* ignore */
    }
  });
}

export function getDesktopWakeState(): DesktopWakeState {
  return { ...state, supported: Boolean(getSpeechRecCtor()) };
}

export function subscribeDesktopWake(cb: WakeListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function configureDesktopWakeHandlers(opts: {
  onTrigger?: WakeTriggerHandler;
  isExternallyPaused?: () => boolean;
}): void {
  if (opts.onTrigger) triggerHandler = opts.onTrigger;
  if (opts.isExternallyPaused) externalPauseCheck = opts.isExternallyPaused;
}

function scheduleRestart(delayMs = 1600): void {
  if (restartTimer) clearTimeout(restartTimer);
  if (!state.enabled) return;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (state.enabled) beginRecognition();
  }, Math.max(1500, delayMs));
}

function beginRecognition(): void {
  const Ctor = getSpeechRecCtor();
  if (!Ctor) {
    state = { ...state, listening: false, error: "Brak wsparcia SpeechRecognition w tej sesji." };
    emit();
    return;
  }
  if (externalPauseCheck && externalPauseCheck()) {
    state = { ...state, listening: false, pausedReason: "Aktywna rozmowa Live" };
    emit();
    scheduleRestart(2500);
    return;
  }
  try {
    if (recognition) {
      recognition.onend = null;
      recognition.stop();
    }
  } catch {
    /* ignore */
  }
  try {
    const rec = new Ctor();
    rec.lang = "pl-PL";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      if (!state.enabled || isSpeaking() || (externalPauseCheck && externalPauseCheck())) return;
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (!res || !res[0]) continue;
        const text = String(res[0].transcript || "").trim();
        if (!text) continue;
        state = { ...state, lastTranscript: text };
        const parsed = extractWakeCommand(text);
        if (parsed.triggered) {
          const now = Date.now();
          if (now - state.lastTriggerAt < 2500) continue;
          // Gdy mamy dalszą komendę, poczekaj na wynik końcowy (isFinal) lub zaakceptuj samo "Hej Jarvis".
          if (parsed.remainder && !res.isFinal) continue;
          state = { ...state, lastTriggerAt: now, pausedReason: null };
          playSynapticCue("wand_connect");
          emit();
          if (triggerHandler) triggerHandler(parsed);
        }
      }
    };
    rec.onerror = (ev) => {
      const errCode = String((ev && ev.error) || "unknown");
      if (errCode === "not-allowed" || errCode === "service-not-allowed") {
        state = { ...state, enabled: false, listening: false, error: "Brak zgody na mikrofon dla „Hej Jarvis”." };
        emit();
        return;
      }
      state = { ...state, error: errCode === "no-speech" ? null : errCode };
      emit();
    };
    rec.onend = () => {
      state = { ...state, listening: false };
      emit();
      if (state.enabled) scheduleRestart(1600);
    };
    recognition = rec;
    rec.start();
    state = { ...state, listening: true, pausedReason: null, error: null };
    emit();
  } catch (e) {
    state = { ...state, listening: false, error: String(e) };
    emit();
    scheduleRestart(3000);
  }
}

export function startDesktopWakeWord(): DesktopWakeState {
  state = { ...state, enabled: true, error: null };
  emit();
  beginRecognition();
  return getDesktopWakeState();
}

export function stopDesktopWakeWord(): DesktopWakeState {
  state = { ...state, enabled: false, listening: false, pausedReason: null };
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (recognition) {
    try {
      recognition.onend = null;
      recognition.stop();
    } catch {
      /* ignore */
    }
    recognition = null;
  }
  emit();
  return getDesktopWakeState();
}

export function toggleDesktopWakeWord(): DesktopWakeState {
  return state.enabled ? stopDesktopWakeWord() : startDesktopWakeWord();
}

export function resetDesktopWakeForTests(): void {
  stopDesktopWakeWord();
  triggerHandler = null;
  externalPauseCheck = null;
  listeners.clear();
  state = {
    enabled: false,
    listening: false,
    supported: Boolean(getSpeechRecCtor()),
    pausedReason: null,
    lastTriggerAt: 0,
    lastTranscript: "",
    error: null,
  };
}
