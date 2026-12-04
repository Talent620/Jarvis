import { Capacitor, registerPlugin } from "@capacitor/core";
import type { ListenCallbacks, VoiceListener } from "./voice";
import { isSpeaking } from "./speakingState";
import { transcribeAudio } from "./transcribe";
import { primaryKey } from "./keys";
import { store } from "./store";
import { setLevel } from "./audioLevel";
import { micAudioConstraints } from "./mic";
import { isColabVoiceAsrReady } from "./colabVoice";
import { normalizeModalVoiceUrl } from "./modalVoice";
import { analyzePolishTurnCompleteness, computeAdaptiveSilenceMs } from "./liveVoicePro";

interface NativeSttHandle { remove(): Promise<void> }
interface NativeSttPlugin {
  isAvailable?: () => Promise<{ available: boolean }>;
  startListening?: (o: { lang: string; continuous: boolean }) => Promise<{ ok: boolean; error?: string }>;
  stopListening?: () => Promise<{ ok: boolean }>;
  addListener?: (event: string, cb: (data: any) => void) => Promise<NativeSttHandle> | NativeSttHandle;
}
const NativeSTT = registerPlugin<NativeSttPlugin>("NativeSTT");

// Rozpoznawanie mowy dla DESKTOPA (Electron / Linux / Windows) i natywnego APK Androida.
// Na Androidzie APK w pierwszej kolejności korzysta z natywnego SpeechRecognizer (NativeSTT — 0 MB, ~150 ms, bez kluczy),
// chyba że podpięto szybkie GPU Whisper (Colab / Modal Voice / Groq).

const WAKE_RE = /d[zż]+[ae]rwis|jarvis|dżarwis/i;
const FRAME_MS = 35;
const MIN_SPEECH_MS = 260; // łapie krótkie „tak/nie/stop/dalej", ale odrzuca trzaski/stuki
const MAX_UTTERANCE_MS = 22000; // bezpiecznik długości nagrania (swobodne dłuższe myśli)

function pickMime(): string {
  const MR = (window as any).MediaRecorder;
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    try { if (MR?.isTypeSupported?.(m)) return m; } catch { /* ignore */ }
  }
  return "";
}

function canUseNativeAndroidStt(): boolean {
  try {
    return (
      Capacitor.getPlatform?.() === "android" &&
      typeof NativeSTT?.startListening === "function" &&
      typeof NativeSTT?.addListener === "function"
    );
  } catch {
    return false;
  }
}

export class WhisperListener implements VoiceListener {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private td: Float32Array = new Float32Array(0);
  private timer: number | null = null;
  private nativeHandles: NativeSttHandle[] = [];
  private usingNative = false;
  private pendingFinalText = "";
  private pendingFinalTimer: ReturnType<typeof setTimeout> | null = null;

  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mime = "";
  private recording = false;
  private busy = false; // trwa transkrypcja — nie zaczynamy nowego segmentu
  private speechMs = 0;
  private silenceMs = 0;
  private utteranceMs = 0;
  private noiseFloor = 0.0015;

  private active = false;
  private bootId = 0;
  private armed: boolean;
  private lang = "pl";
  private fullLang = "pl-PL";

  constructor(private cb: ListenCallbacks) {
    this.armed = !cb.wakeWord;
  }

  get listening(): boolean {
    return this.active;
  }

  start(lang = "pl-PL"): void {
    if (this.active) return;
    this.fullLang = lang || "pl-PL";
    this.lang = this.fullLang.slice(0, 2) || "pl";
    const hasPairedModalVoice = Boolean(
      normalizeModalVoiceUrl(store.settings.modalVoiceUrl || "") && store.settings.keys?.modal?.trim(),
    );
    const hasFastCloudWhisper = Boolean(primaryKey("groq") || isColabVoiceAsrReady() || hasPairedModalVoice);

    // Na Androidzie APK (bez chmury GPU Whisper) użyj natywnego SpeechRecognizer wbudowanego w system (0 MB, ~150 ms, 0 kluczy)!
    if (!hasFastCloudWhisper && canUseNativeAndroidStt()) {
      const myBoot = ++this.bootId;
      this.active = true;
      this.usingNative = true;
      void this.bootNativeAndroid(myBoot);
      return;
    }

    // Tor nagrywany działa, gdy mamy CZYM transkrybować: Google Colab GPU Whisper (0 zł),
    // Modal Voice Whisper (z kluczem), lokalny Whisper (on-device), darmowy Groq ALBO darmowy Gemini Audio STT.
    if (
      !primaryKey("groq") &&
      !primaryKey("gemini") &&
      !store.settings.localStt &&
      !isColabVoiceAsrReady() &&
      !hasPairedModalVoice
    ) {
      this.cb.onError?.("Mowa wymaga rozpoznawania: połącz Google Colab / Modal Voice, dodaj DARMOWY klucz Gemini lub Groq w ⚙ → Mózg albo włącz lokalny Whisper w urządzeniu.");
      this.cb.onEnd?.();
      return;
    }
    this.mime = pickMime();
    const myBoot = ++this.bootId;
    void this.boot(myBoot);
  }

  private clearPendingNativeFinal(): void {
    if (this.pendingFinalTimer !== null) {
      clearTimeout(this.pendingFinalTimer);
      this.pendingFinalTimer = null;
    }
    this.pendingFinalText = "";
  }

  private schedulePendingNativeFlush(myBoot: number, delayMs: number): void {
    if (this.pendingFinalTimer !== null) clearTimeout(this.pendingFinalTimer);
    this.pendingFinalTimer = setTimeout(() => {
      this.pendingFinalTimer = null;
      const buffered = this.pendingFinalText.trim();
      this.pendingFinalText = "";
      if (buffered && myBoot === this.bootId && this.active && !isSpeaking()) {
        this.handleTranscript(buffered);
      }
    }, Math.max(250, Math.min(1200, delayMs)));
  }

  private async bootNativeAndroid(myBoot: number): Promise<void> {
    try {
      const continuous = Boolean(this.cb.continuous || this.cb.wakeWord);
      const add = async (ev: string, fn: (d: any) => void) => {
        const h = await NativeSTT.addListener!(ev, fn);
        if (h) this.nativeHandles.push(h);
      };
      await add("sttPartial", (d) => {
        if (myBoot !== this.bootId || !this.active || isSpeaking()) return;
        const text = String(d?.text || "").trim();
        if (text) {
          // Użytkownik właśnie dopowiada ciąg dalszy niedokończonej myśli — przedłuż okno oczekiwania.
          if (this.pendingFinalText && this.pendingFinalTimer !== null) {
            this.schedulePendingNativeFlush(myBoot, 750);
          }
          if (this.armed) {
            const preview = this.pendingFinalText ? `${this.pendingFinalText} ${text}` : text;
            this.cb.onInterim?.(preview);
          }
        }
      });
      await add("sttRms", (d) => {
        if (myBoot !== this.bootId || !this.active || isSpeaking()) return;
        const rms = Number(d?.rms || 0);
        setLevel(Math.max(0, Math.min(1, rms)));
      });
      await add("sttFinal", (d) => {
        if (myBoot !== this.bootId || !this.active || isSpeaking()) return;
        const text = String(d?.text || "").trim();
        if (!text) return;
        const combined = this.pendingFinalText ? `${this.pendingFinalText} ${text}`.trim() : text;
        const turn = analyzePolishTurnCompleteness(combined);
        if (!turn.complete && combined.length < 180 && continuous) {
          this.pendingFinalText = combined;
          if (this.armed) this.cb.onInterim?.(`${combined}…`);
          this.schedulePendingNativeFlush(myBoot, turn.extraSilenceMs || 650);
          return;
        }
        this.clearPendingNativeFinal();
        this.handleTranscript(combined);
      });
      await add("sttError", (d) => {
        if (myBoot !== this.bootId || !this.active) return;
        this.clearPendingNativeFinal();
        this.cleanupNative();
        this.active = false;
        this.cb.onError?.(String(d?.message || "Chwilowy problem z mikrofonem telefonu."));
      });
      await add("sttEnd", () => {
        if (myBoot !== this.bootId) return;
        if (!continuous) {
          if (this.pendingFinalText) {
            const flushed = this.pendingFinalText.trim();
            this.clearPendingNativeFinal();
            if (flushed) this.handleTranscript(flushed);
          }
          this.cleanupNative();
          this.active = false;
          this.cb.onEnd?.();
        }
      });

      if (myBoot !== this.bootId || !this.active) {
        this.cleanupNative();
        return;
      }
      const res = await NativeSTT.startListening!({ lang: this.fullLang, continuous });
      if (!res?.ok) {
        this.cleanupNative();
        this.active = false;
        if (res?.error === "unavailable" && (store.settings.localStt || primaryKey("gemini"))) {
          this.mime = pickMime();
          void this.boot(myBoot);
          return;
        }
        this.cb.onError?.(
          res?.error === "permission_denied"
            ? "Brak zgody na mikrofon — zezwól na mikrofon w ustawieniach telefonu."
            : "Systemowe rozpoznawanie mowy w telefonie jest niedostępne — sprawdź aplikację Google.",
        );
        this.cb.onEnd?.();
      }
    } catch {
      this.cleanupNative();
      this.active = false;
      if (store.settings.localStt || primaryKey("gemini")) {
        this.mime = pickMime();
        void this.boot(myBoot);
        return;
      }
      this.cb.onError?.("Nie udało się uruchomić mikrofonu telefonu.");
      this.cb.onEnd?.();
    }
  }

  private cleanupNative(): void {
    this.clearPendingNativeFinal();
    const handles = this.nativeHandles.splice(0, this.nativeHandles.length);
    for (const h of handles) {
      try { void h.remove(); } catch { /* ignore */ }
    }
    if (this.usingNative) {
      this.usingNative = false;
      try { void NativeSTT.stopListening?.(); } catch { /* ignore */ }
    }
  }

  private async boot(myBoot: number): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: micAudioConstraints({ channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }),
      });
    } catch (e) {
      if (myBoot !== this.bootId) return;
      const name = e instanceof DOMException ? e.name : "";
      this.cb.onError?.(
        name === "NotAllowedError"
          ? "Brak zgody na mikrofon — zezwól na mikrofon w ustawieniach urządzenia/przeglądarki."
          : name === "NotReadableError"
            ? "Mikrofon jest zajęty przez inną aplikację — zamknij ją i spróbuj ponownie."
            : name === "NotFoundError"
              ? "Nie znaleziono mikrofonu na tym urządzeniu."
              : "Brak dostępu do mikrofonu — sprawdź uprawnienia do mikrofonu.",
      );
      this.cb.onEnd?.();
      return;
    }
    // Jeśli stop() wywołano w trakcie oczekiwania na getUserMedia — natychmiast zwolnij mikrofon!
    if (myBoot !== this.bootId) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      return;
    }
    this.stream = stream;
    this.active = true;
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.td = new Float32Array(this.analyser.fftSize);
    this.timer = window.setInterval(() => this.tick(), FRAME_MS);
  }

  private tick(): void {
    const a = this.analyser;
    if (!a || !this.active) return;
    a.getFloatTimeDomainData(this.td as any);
    let sum = 0;
    for (let i = 0; i < this.td.length; i++) sum += this.td[i] * this.td[i];
    const rms = this.td.length ? Math.sqrt(sum / this.td.length) : 0;
    setLevel(Math.min(1, rms * 12)); // orb pulsuje poziomem (Whisper nie daje tekstu „na żywo")

    const adaptiveSilenceMs = computeAdaptiveSilenceMs(store.settings?.liveVoicePacing, this.speechMs);
    const effectiveSilenceMs =
      this.speechMs >= MIN_SPEECH_MS && this.speechMs <= 850 && store.settings?.liveVoicePacing !== "patient"
        ? Math.max(420, Math.round(adaptiveSilenceMs * 0.78))
        : adaptiveSilenceMs;

    // Wyciszenie na czas mówienia JARVIS-a: nie nasłuchujemy własnego głosu (echo/samowyzwalanie).
    // Jeśli akurat trwało nagranie, domknij je (wynik dojdzie), ale nie zaczynaj nowego.
    if (isSpeaking()) {
      if (this.recording) {
        this.silenceMs += FRAME_MS;
        if (this.silenceMs >= effectiveSilenceMs) this.endSegment();
      }
      return;
    }

    const threshold = Math.max(0.0052, this.noiseFloor * 2.15);
    const voiced = rms > threshold;

    if (this.busy) return; // czekamy na wynik transkrypcji — nie nagrywamy nowego

    if (voiced) {
      if (!this.recording) {
        this.beginSegment();
        if (this.recording && this.armed) this.cb.onInterim?.("Słyszę Cię…");
      }
      this.speechMs += FRAME_MS;
      this.silenceMs = 0;
    } else {
      this.noiseFloor = this.noiseFloor * 0.97 + rms * 0.03;
      if (this.recording) this.silenceMs += FRAME_MS;
    }

    if (this.recording) {
      this.utteranceMs += FRAME_MS;
      const done = this.silenceMs >= effectiveSilenceMs || this.utteranceMs >= MAX_UTTERANCE_MS;
      if (done) this.endSegment();
    }
  }

  private beginSegment(): void {
    if (!this.stream) return;
    this.chunks = [];
    this.speechMs = 0;
    this.silenceMs = 0;
    this.utteranceMs = 0;
    try {
      this.rec = this.mime ? new MediaRecorder(this.stream, { mimeType: this.mime }) : new MediaRecorder(this.stream);
    } catch {
      this.rec = new MediaRecorder(this.stream);
    }
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.onstop = () => this.onSegmentReady();
    try { this.rec.start(150); this.recording = true; } catch {
      try { this.rec.start(); this.recording = true; } catch { this.recording = false; }
    }
  }

  private endSegment(): void {
    this.recording = false;
    this.busy = true; // wstrzymaj nowe nagrania do czasu wyniku
    if (this.armed && this.speechMs >= MIN_SPEECH_MS) {
      this.cb.onInterim?.("Rozpoznaję mowę…");
    }
    try { this.rec?.stop(); } catch { this.busy = false; }
  }

  private async onSegmentReady(): Promise<void> {
    const speechMs = this.speechMs;
    const blob = new Blob(this.chunks, { type: this.mime || "audio/webm" });
    this.chunks = [];
    // Za krótkie / puste = szum, nie wysyłamy do Whisper (oszczędzamy limit).
    if (speechMs < MIN_SPEECH_MS || blob.size < 900) { this.busy = false; return; }

    const r = await transcribeAudio(blob, this.lang);
    this.busy = false;
    if (!this.active) return;
    if ("error" in r) { this.cb.onError?.(r.error); return; }
    const clean = (r.text || "").trim();
    if (!clean) return;
    this.handleTranscript(clean);
  }

  private handleTranscript(text: string): void {
    if (!this.armed) {
      // Tryb słowa „Jarvis": czekamy, aż padnie — wtedy bierzemy resztę jako komendę.
      if (WAKE_RE.test(text)) {
        this.armed = true;
        this.cb.onWake?.();
        const rest = text.replace(/^.*?(jarvis|dżarwis|d[zż]+[ae]rwis)[\s,:.!-]*/i, "").trim();
        if (rest) {
          this.cb.onFinal(rest);
          if (this.cb.wakeWord) this.armed = false;
        }
      }
      return;
    }
    const command = text.replace(/^.*?(jarvis|dżarwis)[\s,:.!-]*/i, "").trim() || text;
    this.cb.onFinal(command);
    if (this.cb.wakeWord) {
      this.armed = false; // wróć do nasłuchu słowa-klucza
    } else if (!this.cb.continuous) {
      // Pojedyncza wypowiedź — kończymy nasłuch (jak Web Speech bez wakeWord).
      this.stop();
      this.cb.onEnd?.();
    }
    // Tryb ciągły (Słuchawki) — zostajemy uzbrojeni i słuchamy dalej.
  }

  stop(): void {
    this.bootId++;
    this.cleanupNative();
    if (!this.active && !this.timer) return;
    this.active = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    try { if (this.recording) this.rec?.stop(); } catch { /* ignore */ }
    this.recording = false;
    this.busy = false;
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { void this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null; this.analyser = null; this.stream = null;
    setLevel(0);
  }
}
