// === Odcisk głosu (speaker fingerprint) — reaguj tylko na MÓJ głos ===
// Standard rozpoznawania mówcy to cechy widmowe (MFCC / log-mel). Korzystamy z
// FFT wbudowanego w przeglądarkę (AnalyserNode) — bez pobierania modeli, w 100%
// lokalnie i prywatnie. Z próbek Twojego głosu budujemy „profil", a każdą
// wypowiedź porównujemy kosinusowo. To NIE jest biometria bankowa, ale skutecznie
// odsiewa inne głosy, telewizor i (w dużej mierze) tło — a wszystko offline.
//
// Uczciwie: najmocniejszą dokładność daje sieć neuronowa (np. Picovoice Eagle);
// tu stawiamy na lekkość, prywatność i zero pobierania.

const F_MIN = 90;
const F_MAX = 7600;

const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m: number) => 700 * (10 ** (m / 2595) - 1);

/**
 * Redukcja widma (dB z AnalyserNode) do N pasm mel — zwarty wektor cech głosu.
 * freqDb: getFloatFrequencyData (długość = fftSize/2), wartości w dB.
 */
export function melBands(freqDb: Float32Array, sampleRate: number, nBands = 24): number[] {
  const bins = freqDb.length;
  const nyquist = sampleRate / 2;
  const melMin = hzToMel(F_MIN);
  const melMax = hzToMel(Math.min(F_MAX, nyquist));
  const out: number[] = [];
  for (let b = 0; b < nBands; b++) {
    const loHz = melToHz(melMin + ((melMax - melMin) * b) / nBands);
    const hiHz = melToHz(melMin + ((melMax - melMin) * (b + 1)) / nBands);
    const loBin = Math.max(0, Math.floor((loHz / nyquist) * bins));
    const hiBin = Math.min(bins - 1, Math.ceil((hiHz / nyquist) * bins));
    let sum = 0;
    let cnt = 0;
    for (let i = loBin; i <= hiBin; i++) {
      const v = freqDb[i];
      if (Number.isFinite(v)) { sum += v; cnt++; }
    }
    out.push(cnt ? sum / cnt : -120);
  }
  return out;
}

/** Normalizacja wektora (odejmij średnią, podziel przez normę) — odporność na głośność. */
export function normalize(v: number[]): number[] {
  if (!v.length) return v;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const c = v.map((x) => x - mean);
  const norm = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1;
  return c.map((x) => x / norm);
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/** Uśrednij wektory ramek w jeden embedding wypowiedzi (po normalizacji). */
export function embed(frames: number[][]): number[] {
  if (!frames.length) return [];
  const n = frames[0].length;
  const acc = new Array(n).fill(0);
  for (const f of frames) {
    const nf = normalize(f);
    for (let i = 0; i < n; i++) acc[i] += nf[i];
  }
  return normalize(acc.map((x) => x / frames.length));
}

/** Zbuduj profil z kilku próbek (embeddingów) — uśredniony, znormalizowany. */
export function buildProfile(samples: number[][]): number[] {
  return embed(samples);
}

/** Dopasowanie wypowiedzi do profilu (0..1). Próg ~0.6–0.75 zwykle dobry. */
export function matchScore(profile: number[], utterance: number[]): number {
  if (!profile.length || !utterance.length) return 0;
  return Math.max(0, cosine(normalize(profile), normalize(utterance)));
}

// ============================================================================
// JARVIS 7.0 — Głosowy Zamek Szefa (Voiceprint Authority Lock)
// ============================================================================

export type VoiceAuthVerdict = "OWNER_VERIFIED" | "GUEST_MODE" | "UNENROLLED";
export type VoiceCheckMode = "live_mic" | "demo_simulation";

export interface OwnerVoiceLockState {
  enabled: boolean;
  enrolled: boolean;
  threshold: number;
  samplesCount: number;
  ownerName: string;
  lastVerdict: VoiceAuthVerdict | null;
  lastScorePct: number | null;
  lastCheckMode: VoiceCheckMode | null;
  lastMessage: string;
}

export interface VoiceVerifyResult {
  ok: boolean;
  verdict: VoiceAuthVerdict;
  score: number;
  scorePct: number;
  mode: VoiceCheckMode;
  message: string;
}

const VOICE_LOCK_KEY = "jarvis.voiceprint.owner.v1";

interface StoredVoiceLockData {
  enabled: boolean;
  threshold: number;
  samplesCount: number;
  ownerName: string;
  profile: number[];
  lastVerdict: VoiceAuthVerdict | null;
  lastScorePct: number | null;
  lastCheckMode: VoiceCheckMode | null;
  lastMessage: string;
}

let memoryVoiceLock: StoredVoiceLockData | null = null;

function hasStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

function defaultLockData(): StoredVoiceLockData {
  return {
    enabled: false,
    threshold: 0.68,
    samplesCount: 0,
    ownerName: "Szef",
    profile: [],
    lastVerdict: null,
    lastScorePct: null,
    lastCheckMode: null,
    lastMessage: "Zamek głosowy nie jest jeszcze skonfigurowany — nagraj próbki głosu albo użyj testu pokazowego.",
  };
}

function loadLockData(): StoredVoiceLockData {
  if (memoryVoiceLock) return { ...memoryVoiceLock, profile: memoryVoiceLock.profile.slice() };
  if (hasStorage()) {
    try {
      const raw = localStorage.getItem(VOICE_LOCK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredVoiceLockData>;
        const data: StoredVoiceLockData = {
          enabled: Boolean(parsed.enabled),
          threshold: typeof parsed.threshold === "number" && parsed.threshold >= 0.35 && parsed.threshold <= 0.95 ? parsed.threshold : 0.68,
          samplesCount: Number(parsed.samplesCount || 0),
          ownerName: String(parsed.ownerName || "Szef").slice(0, 40),
          profile: Array.isArray(parsed.profile) ? parsed.profile.filter((x) => typeof x === "number") : [],
          lastVerdict: parsed.lastVerdict || null,
          lastScorePct: typeof parsed.lastScorePct === "number" ? parsed.lastScorePct : null,
          lastCheckMode: parsed.lastCheckMode || null,
          lastMessage: String(parsed.lastMessage || ""),
        };
        memoryVoiceLock = data;
        return { ...data, profile: data.profile.slice() };
      }
    } catch {
      /* ignore */
    }
  }
  return defaultLockData();
}

function saveLockData(data: StoredVoiceLockData): void {
  memoryVoiceLock = { ...data, profile: data.profile.slice() };
  if (hasStorage()) {
    try {
      localStorage.setItem(VOICE_LOCK_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  }
}

export function getOwnerVoiceLockState(): OwnerVoiceLockState {
  const d = loadLockData();
  return {
    enabled: d.enabled,
    enrolled: d.profile.length > 0,
    threshold: d.threshold,
    samplesCount: d.samplesCount,
    ownerName: d.ownerName,
    lastVerdict: d.lastVerdict,
    lastScorePct: d.lastScorePct,
    lastCheckMode: d.lastCheckMode,
    lastMessage: d.lastMessage,
  };
}

export function setOwnerVoiceLockEnabled(enabled: boolean): OwnerVoiceLockState {
  const d = loadLockData();
  d.enabled = Boolean(enabled);
  d.lastMessage = d.enabled
    ? (d.profile.length > 0 ? "Głosowy Zamek Szefa WŁĄCZONY." : "Zamek włączony — użyj próbek głosu, aby skalibrować profil właściciela.")
    : "Głosowy Zamek Szefa WYŁĄCZONY (pełny tryb właściciela).";
  saveLockData(d);
  return getOwnerVoiceLockState();
}

export function enrollOwnerVoiceProfile(samples: number[][], ownerName = "Szef"): OwnerVoiceLockState {
  const valid = (samples || []).filter((s) => Array.isArray(s) && s.length >= 4);
  if (!valid.length) return getOwnerVoiceLockState();
  const profile = buildProfile(valid);
  const d = loadLockData();
  d.profile = profile;
  d.samplesCount = valid.length;
  d.ownerName = String(ownerName || "Szef").trim().slice(0, 40) || "Szef";
  d.enabled = true;
  d.lastVerdict = "OWNER_VERIFIED";
  d.lastScorePct = 100;
  d.lastCheckMode = "live_mic";
  d.lastMessage = `Zapisano odcisk głosu dla: ${d.ownerName} (${d.samplesCount} próbek).`;
  saveLockData(d);
  return getOwnerVoiceLockState();
}

export function verifySpeakerVoice(
  utterance: number[],
  opts: { mode?: VoiceCheckMode; sensitiveAction?: string } = {},
): VoiceVerifyResult {
  const d = loadLockData();
  const mode: VoiceCheckMode = opts.mode || "live_mic";
  const actionLabel = String(opts.sensitiveAction || "operacje krytyczne i finanse").trim();

  if (!d.profile.length) {
    return {
      ok: true,
      verdict: "UNENROLLED",
      score: 0,
      scorePct: 0,
      mode,
      message: "Brak zapisanego profilu głosu właściciela — pracuję w domyślnym trybie właściciela.",
    };
  }

  const score = matchScore(d.profile, utterance || []);
  const scorePct = Math.round(score * 100);
  const verified = score >= d.threshold;
  const verdict: VoiceAuthVerdict = verified ? "OWNER_VERIFIED" : "GUEST_MODE";
  const message = verified
    ? `Rozpoznano głos właściciela (${d.ownerName}, zgodność ${scorePct}%). Pełny dostęp odblokowany.`
    : `Rozpoznaję głos gościa — zgodność z właścicielem wynosi ${scorePct}%. Chętnie pogadam albo przetestuję Twój pomysł w Radzie Nadzorczej, ale ${actionLabel} słuchają wyłącznie Szefa.`;

  d.lastVerdict = verdict;
  d.lastScorePct = scorePct;
  d.lastCheckMode = mode;
  d.lastMessage = message;
  saveLockData(d);

  return { ok: verified, verdict, score, scorePct, mode, message };
}

/**
 * Deterministyczny test pokazowy Zamka Głosowego przed znajomymi.
 * Jawnie oznaczony jako `mode: "demo_simulation"` — nigdy nie udaje pomiaru z mikrofonu.
 */
export function runVoiceLockDemoCheck(
  asRole: "owner" | "guest",
  sensitiveAction = "skarbiec ImPULS i sterowanie sprzętem",
): VoiceVerifyResult {
  const d = loadLockData();
  const baseProfile =
    d.profile.length >= 8
      ? d.profile
      : [0.9, 0.72, 0.55, 0.4, 0.25, 0.15, -0.2, -0.4, -0.65, -0.8, -0.7, -0.5];
  if (!d.profile.length) {
    d.profile = normalize(baseProfile);
    d.samplesCount = 3;
    saveLockData(d);
  }
  const probe =
    asRole === "owner"
      ? baseProfile.map((v, i) => v + (i % 2 === 0 ? 0.04 : -0.04))
      : baseProfile.map((v, i) => (i % 2 === 0 ? -v * 0.9 : v * 0.25));
  return verifySpeakerVoice(probe, { mode: "demo_simulation", sensitiveAction });
}

/**
 * Pobiera realną próbkę odcisku głosu z mikrofonu (`AnalyserNode` -> `melBands`).
 */
export async function captureLiveMicVoiceprintSample(durationMs = 1800): Promise<number[] | null> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    const buf = new Float32Array(analyser.frequencyBinCount);
    const frames: number[][] = [];
    const endAt = Date.now() + Math.max(400, Math.min(5000, durationMs));
    while (Date.now() < endAt) {
      analyser.getFloatFrequencyData(buf);
      frames.push(melBands(buf, ctx.sampleRate, 24));
      await new Promise((r) => setTimeout(r, 80));
    }
    return frames.length > 0 ? embed(frames) : null;
  } catch {
    return null;
  } finally {
    try {
      stream?.getTracks().forEach((t) => t.stop());
      await ctx?.close();
    } catch {
      /* ignore */
    }
  }
}

export function resetVoiceLockForTests(): void {
  memoryVoiceLock = null;
  if (hasStorage()) {
    try {
      localStorage.removeItem(VOICE_LOCK_KEY);
    } catch {
      /* ignore */
    }
  }
}
