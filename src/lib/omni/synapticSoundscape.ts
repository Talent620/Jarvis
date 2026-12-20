/**
 * JARVIS 7.0 — Synaptic Soundscape Engine (WebAudio API, 0 MB MP3, < 0.2% CPU)
 *
 * Zapewnia organiczną akustykę interfejsu oraz ultra-lekki tryb pracy głębokiej:
 * - Mikro-akordy (boot, think, boardroom, success, alert, wand_connect) z miękką obwiednią ADSR.
 * - Ambient Focus:
 *     * "obsidian_40hz" — delikatne binauralne uderzenie Gamma 40 Hz (200 Hz L / 240 Hz R) + ciepły podkład.
 *     * "rain_velvet"   — szum różowy filtrowany dolnoprzepustowo (~650 Hz).
 *     * "deep_space"    — cichy dron sub-harmoniczny (65 Hz + kwinta 98 Hz).
 * - Auto-Ducking: płynnie ścisza tło o 75% (180 ms), gdy JARVIS zaczyna mówić, i przywraca po zakończeniu.
 * - Pełny bezpieczny no-op w Node / Vitest (gdy brak AudioContext).
 *
 * 100% ES2019 safe (zero lookbehind, zero klas Unicode, zero replaceAll, zero at()).
 */

export type SynapticCueKind = "boot" | "think" | "boardroom" | "success" | "alert" | "wand_connect";
export type AmbientFocusMode = "off" | "obsidian_40hz" | "rain_velvet" | "deep_space";

export interface SynapticSoundscapeState {
  cuesEnabled: boolean;
  ambientMode: AmbientFocusMode;
  ducked: boolean;
  ambientVolume: number;
  lastCue: SynapticCueKind | null;
  lastCueAt: number;
  audioSupported: boolean;
}

type Listener = (state: SynapticSoundscapeState) => void;

const STORAGE_KEY_CUES = "jarvis.synaptic.cues";
const STORAGE_KEY_VOLUME = "jarvis.synaptic.volume";

function readInitialCues(): boolean {
  try {
    if (typeof localStorage === "undefined") return true;
    const raw = localStorage.getItem(STORAGE_KEY_CUES);
    if (raw === "0" || raw === "false") return false;
  } catch {
    /* ignore */
  }
  return true;
}

function readInitialVolume(): number {
  try {
    if (typeof localStorage === "undefined") return 0.22;
    const raw = Number(localStorage.getItem(STORAGE_KEY_VOLUME));
    if (Number.isFinite(raw) && raw >= 0.02 && raw <= 0.6) return raw;
  } catch {
    /* ignore */
  }
  return 0.22;
}

function getAudioCtor(): (new () => AudioContext) | null {
  try {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
    return w.AudioContext || w.webkitAudioContext || null;
  } catch {
    return null;
  }
}

let sharedCtx: AudioContext | null = null;
let ambientNodes: {
  gain: GainNode;
  stop: () => void;
} | null = null;

const listeners = new Set<Listener>();

let state: SynapticSoundscapeState = {
  cuesEnabled: readInitialCues(),
  ambientMode: "off",
  ducked: false,
  ambientVolume: readInitialVolume(),
  lastCue: null,
  lastCueAt: 0,
  audioSupported: Boolean(getAudioCtor()),
};

function emit(): void {
  const snap = getSynapticState();
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* ignore */
    }
  });
}

function ensureContext(): AudioContext | null {
  const Ctor = getAudioCtor();
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedCtx.state === "suspended") {
    try {
      void sharedCtx.resume();
    } catch {
      /* ignore */
    }
  }
  return sharedCtx;
}

export function getSynapticState(): SynapticSoundscapeState {
  return { ...state, audioSupported: Boolean(getAudioCtor()) };
}

export function subscribeSynapticSoundscape(cb: Listener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function setSynapticCuesEnabled(enabled: boolean): SynapticSoundscapeState {
  state = { ...state, cuesEnabled: Boolean(enabled) };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_CUES, state.cuesEnabled ? "1" : "0");
    }
  } catch {
    /* ignore */
  }
  emit();
  return getSynapticState();
}

export function setSynapticAmbientVolume(vol: number): SynapticSoundscapeState {
  const clamped = Math.max(0.02, Math.min(0.6, Number.isFinite(vol) ? vol : 0.22));
  state = { ...state, ambientVolume: clamped };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_VOLUME, String(clamped));
    }
  } catch {
    /* ignore */
  }
  if (ambientNodes && sharedCtx) {
    const target = state.ducked ? clamped * 0.25 : clamped;
    try {
      ambientNodes.gain.gain.cancelScheduledValues(sharedCtx.currentTime);
      ambientNodes.gain.gain.linearRampToValueAtTime(target, sharedCtx.currentTime + 0.14);
    } catch {
      /* ignore */
    }
  }
  emit();
  return getSynapticState();
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = "sine",
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffsetSec;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + durationSec + 0.03);
}

/**
 * Odtwarza dyskretny, filmowy sygnał WebAudio. Bezpieczny no-op gdy brak AudioContext lub wyciszono.
 */
export function playSynapticCue(kind: SynapticCueKind): boolean {
  state = { ...state, lastCue: kind, lastCueAt: Date.now() };
  emit();
  if (!state.cuesEnabled) return false;
  const ctx = ensureContext();
  if (!ctx) return false;

  try {
    if (kind === "boot") {
      scheduleTone(ctx, 261.63, 0, 0.42, 0.032, "sine");
      scheduleTone(ctx, 329.63, 0.08, 0.44, 0.028, "sine");
      scheduleTone(ctx, 392.0, 0.16, 0.56, 0.026, "triangle");
      scheduleTone(ctx, 523.25, 0.24, 0.72, 0.02, "sine");
    } else if (kind === "think") {
      scheduleTone(ctx, 146.83, 0, 0.45, 0.022, "sine");
      scheduleTone(ctx, 220.0, 0.12, 0.48, 0.015, "sine");
    } else if (kind === "boardroom") {
      scheduleTone(ctx, 392.0, 0, 0.34, 0.032, "triangle");
      scheduleTone(ctx, 493.88, 0.1, 0.42, 0.03, "sine");
      scheduleTone(ctx, 587.33, 0.2, 0.58, 0.026, "sine");
    } else if (kind === "success") {
      scheduleTone(ctx, 440.0, 0, 0.24, 0.026, "sine");
      scheduleTone(ctx, 554.37, 0.08, 0.32, 0.028, "sine");
    } else if (kind === "wand_connect") {
      scheduleTone(ctx, 523.25, 0, 0.18, 0.026, "sine");
      scheduleTone(ctx, 659.25, 0.07, 0.2, 0.028, "sine");
      scheduleTone(ctx, 783.99, 0.14, 0.34, 0.025, "sine");
    } else if (kind === "alert") {
      scheduleTone(ctx, 196.0, 0, 0.22, 0.04, "sawtooth");
      scheduleTone(ctx, 146.83, 0.18, 0.34, 0.04, "triangle");
    }
    return true;
  } catch {
    return false;
  }
}

function stopCurrentAmbient(): void {
  if (!ambientNodes) return;
  const old = ambientNodes;
  ambientNodes = null;
  try {
    old.stop();
  } catch {
    /* ignore */
  }
}

function startObsidian40Hz(ctx: AudioContext, masterGain: GainNode): () => void {
  const oscL = ctx.createOscillator();
  const oscR = ctx.createOscillator();
  const oscWarm = ctx.createOscillator();
  const warmGain = ctx.createGain();
  warmGain.gain.value = 0.28;

  oscL.type = "sine";
  oscR.type = "sine";
  oscWarm.type = "sine";
  oscL.frequency.value = 200;
  oscR.frequency.value = 240; // binauralne uderzenie Gamma 40 Hz
  oscWarm.frequency.value = 100;

  let merged = false;
  if (typeof ctx.createChannelMerger === "function") {
    const merger = ctx.createChannelMerger(2);
    oscL.connect(merger, 0, 0);
    oscR.connect(merger, 0, 1);
    merger.connect(masterGain);
    merged = true;
  }
  if (!merged) {
    oscL.connect(masterGain);
    oscR.connect(masterGain);
  }
  oscWarm.connect(warmGain);
  warmGain.connect(masterGain);

  oscL.start();
  oscR.start();
  oscWarm.start();
  return () => {
    try { oscL.stop(); } catch { /* ignore */ }
    try { oscR.stop(); } catch { /* ignore */ }
    try { oscWarm.stop(); } catch { /* ignore */ }
    try { masterGain.disconnect(); } catch { /* ignore */ }
  };
}

function startVelvetRain(ctx: AudioContext, masterGain: GainNode): () => void {
  const sampleRate = ctx.sampleRate || 44100;
  const len = sampleRate * 2;
  const buf = ctx.createBuffer(1, len, sampleRate);
  const data = buf.getChannelData(0);
  // Filtr Paula Kelleta — lekki szum różowy.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.015) * 1.4;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 650;
  filter.Q.value = 0.6;

  src.connect(filter);
  filter.connect(masterGain);
  src.start();
  return () => {
    try { src.stop(); } catch { /* ignore */ }
    try { masterGain.disconnect(); } catch { /* ignore */ }
  };
}

function startDeepSpace(ctx: AudioContext, masterGain: GainNode): () => void {
  const sub = ctx.createOscillator();
  const fifth = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  sub.type = "sine";
  fifth.type = "triangle";
  sub.frequency.value = 65.41; // C2
  fifth.frequency.value = 98.0; // G2
  lp.type = "lowpass";
  lp.frequency.value = 180;

  sub.connect(lp);
  fifth.connect(lp);
  lp.connect(masterGain);
  sub.start();
  fifth.start();
  return () => {
    try { sub.stop(); } catch { /* ignore */ }
    try { fifth.stop(); } catch { /* ignore */ }
    try { masterGain.disconnect(); } catch { /* ignore */ }
  };
}

export function setAmbientFocusMode(mode: AmbientFocusMode): SynapticSoundscapeState {
  stopCurrentAmbient();
  state = { ...state, ambientMode: mode };
  if (mode === "off") {
    emit();
    return getSynapticState();
  }
  const ctx = ensureContext();
  if (!ctx) {
    emit();
    return getSynapticState();
  }
  try {
    const masterGain = ctx.createGain();
    const target = state.ducked ? state.ambientVolume * 0.25 : state.ambientVolume;
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(target, ctx.currentTime + 0.6);
    masterGain.connect(ctx.destination);

    let stopFn: () => void;
    if (mode === "obsidian_40hz") {
      stopFn = startObsidian40Hz(ctx, masterGain);
    } else if (mode === "rain_velvet") {
      stopFn = startVelvetRain(ctx, masterGain);
    } else {
      stopFn = startDeepSpace(ctx, masterGain);
    }
    ambientNodes = { gain: masterGain, stop: stopFn };
  } catch {
    /* degradacja bez wyjątku */
  }
  emit();
  return getSynapticState();
}

export function cycleAmbientFocusMode(): SynapticSoundscapeState {
  const order: AmbientFocusMode[] = ["off", "obsidian_40hz", "rain_velvet", "deep_space"];
  const idx = order.indexOf(state.ambientMode);
  const next = order[(idx + 1) % order.length];
  return setAmbientFocusMode(next);
}

/**
 * Auto-Ducking: gdy JARVIS mówi, płynnie ścisza tło o 75% (180 ms), a potem przywraca.
 */
export function setSynapticVoiceDucking(isSpeaking: boolean): void {
  const next = Boolean(isSpeaking);
  if (state.ducked === next) return;
  state = { ...state, ducked: next };
  if (ambientNodes && sharedCtx) {
    const target = next ? state.ambientVolume * 0.25 : state.ambientVolume;
    try {
      ambientNodes.gain.gain.cancelScheduledValues(sharedCtx.currentTime);
      ambientNodes.gain.gain.linearRampToValueAtTime(target, sharedCtx.currentTime + 0.18);
    } catch {
      /* ignore */
    }
  }
  emit();
}

export function resetSynapticSoundscapeForTests(): void {
  stopCurrentAmbient();
  state = {
    cuesEnabled: true,
    ambientMode: "off",
    ducked: false,
    ambientVolume: 0.22,
    lastCue: null,
    lastCueAt: 0,
    audioSupported: Boolean(getAudioCtor()),
  };
  listeners.clear();
}

export function describeAmbientMode(mode: AmbientFocusMode): string {
  if (mode === "obsidian_40hz") return "40 Hz Gamma";
  if (mode === "rain_velvet") return "Szum aksamitny";
  if (mode === "deep_space") return "Głęboki kosmos";
  return "Skupienie";
}
