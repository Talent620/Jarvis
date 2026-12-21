import { createListener, speak, stopSpeaking, isSpeechSupported, type VoiceListener } from "./voice";
import { BargeInController } from "./modalVoice";
import { askJarvis } from "./brain";
import { store } from "./store";
import { needsVerification, verifyAndCorrect } from "./selfVerify";
import { detectDecision } from "./decisions";
import { recordBossDecision } from "./bossMemory";
import { confidencePct, confidencePreface, isRiskyCommand, isExplainRequest, explainTrace, predictNext, type BossTrace, type VerifyResult } from "./bossInsight";
import { providerShortName } from "./providerNames";
import { fallbackNotice, fallbackVoiceLine, shouldAnnounceFallback } from "./providers/registry";
import { isDesktop } from "./desktop";
import { abortOmniPilot, executeOmniVoiceCommand } from "./omniPilot";
import { stopOmniSentinel } from "./omniSentinel";
import { hasAnyInAppPopupOpen, tryResolveInAppPopupByVoice } from "./voicePopupClicker";
import { stopAllGoals } from "./goalControl";
import { toast } from "./toast";
import { parseBossMeta } from "./boss";
import { formatForSpokenPolish } from "./soulModes";
import { recordCorrectionLesson } from "./sleepCompute";
import { handleVoiceOrChatGoalCommand, shortenForVoice } from "./goalVoiceBridge";
import { LiveSentenceStreamChunker, autoCaptureLiveMemoryFact } from "./liveConversationIntelligence";
import { buildVoiceEpistemicCue } from "./deepThinking";
import {
  AcousticBargeInMonitor,
  detectLiveVoiceIntent,
  detectUserConversationalVibe,
  playLiveCue,
  ProgressiveSpeechPipeline,
  resolveLiveNeuralSynthesizer,
  resolveLiveProsody,
  shapePolishForNeuralTts,
  type LiveVoiceIntent,
} from "./liveVoicePro";
import { buildResumeWorkBriefing, detectResumeWorkIntent } from "./taskCheckpointLedger";
import { isIncognitoActive } from "./incognitoSession";
import { buildStanceSystemDirective, parseVoiceStanceOverride, type ConversationStance } from "./voiceStance";
import type { LivePersona } from "./jarvisLiveClient";
import type { Msg, ProviderId } from "./providers/types";
import type { Settings } from "../types";

const isColabTunnelUrl = (url?: string): boolean =>
  /trycloudflare\.com|ngrok(?:-free)?\.(?:app|io|dev)|127\.0\.0\.1:8765/i.test(String(url || "").trim());

export type LoopState = "listening" | "thinking" | "speaking" | "error" | "closed";

export interface ConversationLoopTurnEvent {
  id: string;
  role: "user" | "assistant";
  text: string;
  streaming?: boolean;
  interrupted?: boolean;
  model?: string;
  via?: ProviderId;
  hasVision?: boolean;
}

export interface ConversationLoopMetrics {
  model?: string;
  via?: ProviderId;
  ttftMs: number;
  ttfaMs?: number;
  totalMs: number;
  ttsEngine?: string;
  fellBack: boolean;
  fallbackReason?: string | null;
}

export interface ConversationLoopOptions {
  verify?: boolean;
  captureDecisions?: boolean;
  stallMs?: number;
  insight?: boolean;
  /** Strumieniuj mowę zdanie po zdaniu z równoległym prefetchem audio (0 ms przerwy między zdaniami!). */
  progressiveTts?: boolean;
  /** Aktywna persona (dobiera prozodię rate/pitch dla głosów neuronowych). */
  persona?: LivePersona;
  /** Hands-free przerywanie głosem (acoustic barge-in) podczas mówienia JARVIS-a. */
  handsFreeBargeIn?: boolean;
  /** Subtelne sygnały akustyczne WebAudio (start nasłuchu, myślenie, przerwanie). */
  earcons?: boolean;
  /** Opcjonalny callback zwracający świeżą klatkę JPEG z aktywnej kamery (Colab/Cloud Vision). */
  captureFrame?: () => { data: string; mediaType: string } | null;
  /** Callback wywoływany przy wykryciu komendy sterującej głosem (zmiana głosu/tempa/persony/pamięci). */
  onVoiceIntent?: (intent: LiveVoiceIntent) => void;
  /** Callback wywoływany przy natychmiastowym przerwaniu (barge-in — ręcznym lub akustycznym). */
  onBargeIn?: () => void;
  /** Callback wywoływany przy zmianie trybu rozmowy (swobodna dyskusja ⇄ wykonaj natychmiast). */
  onStanceChanged?: (stance: ConversationStance) => void;
  /** Limit zdań / znaków w pojedynczej odpowiedzi głosowej (domyślnie 3 zdania w BossMode, 12 w trybie Live). */
  maxSpokenSentences?: number;
  maxSpokenChars?: number;
  onStatus?: (status: string | null) => void;
  onTurn?: (turn: ConversationLoopTurnEvent) => void;
  onMetrics?: (metrics: ConversationLoopMetrics) => void;
}

// Rozmowa na żywo niezależna od Gemini Live: nasłuch (STT) → JARVIS (dowolny
// dostawca, w tym Google Colab GPU + Vision) → bezszwowy prefetch TTS (0 ms przerw) → znów nasłuch,
// z prawdziwym wyciszeniem (Mute) i hands-free akustycznym przerwaniem (Barge-In).
export class ConversationLoop {
  private listener: VoiceListener | null = null;
  private history: Msg[] = [];
  private closed = false;
  private processing = false;
  private muted = false;
  private wantListen = false; // czy wznawiać nasłuch (tryb głosowy); w trybie tekstowym false
  private turnSeq = 0; // monotoniczny licznik tur — natychmiast unieważnia kolejki TTS po barge-in
  private activeAbort: AbortController | null = null;
  private activePipeline: ProgressiveSpeechPipeline | null = null;
  private acousticBargeMonitor: AcousticBargeInMonitor | null = null;
  private persona: LivePersona = "natural";
  private stance: ConversationStance = "companion_debate";
  private handsFreeBargeIn = false;
  private earconsEnabled = false;
  private voiceOverride = "";
  private readonly bargeIn = new BargeInController({
    onInterrupt: () => {
      this.turnSeq += 1;
      try { this.activeAbort?.abort(); } catch { /* ignore */ }
      this.activeAbort = null;
      this.activePipeline?.cancel();
      this.activePipeline = null;
      this.acousticBargeMonitor?.stop();
      stopSpeaking();
      playLiveCue("barge_in", this.earconsEnabled);
      try { if (!isIncognitoActive()) recordCorrectionLesson("", true); } catch { /* best-effort */ }
      if (!this.closed) {
        this.opts.onBargeIn?.();
        this.onCaption("✋ Przerwano — słucham…");
        this.onState("listening");
      }
    },
  });

  constructor(
    private onState: (s: LoopState, detail?: string) => void,
    private onCaption: (text: string) => void,
    // Dostrojenie głosu (np. „robot" w Trybie Szefa): nadpisuje pola ustawień przy TTS.
    private voiceTune?: Partial<Settings>,
    // Dodatkowa instrukcja systemowa (persona) doklejana do promptu agenta.
    private systemSuffix?: string,
    // Preferowany („najmocniejszy zmierzony") mózg — auto-router Szefa.
    private prefer?: { provider: ProviderId; model: string },
    // Opcje Szefa i Live: weryfikacja, pamięć decyzji, watchdog czasu, progressive TTS, telemetria.
    private opts: ConversationLoopOptions = {},
  ) {
    this.persona = opts.persona || "natural";
    this.handsFreeBargeIn = Boolean(opts.handsFreeBargeIn);
    this.earconsEnabled = Boolean(opts.earcons);
  }

  private lastTrace: BossTrace | null = null; // czarna skrzynka ostatniego działania
  private lastReply = ""; // ostatnia wypowiedź Szefa — do meta-rozkazu „powtórz"
  // Zapasowy dostawca z poprzedniej odpowiedzi (null = poprzednio bez failoveru) — żeby ogłaszać
  // przełączenie przy ZMIANIE stanu, a nie przerywać każdej kolejnej odpowiedzi tego samego zapasu.
  private lastFallbackVia: ProviderId | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;

  static supported(): boolean {
    return isSpeechSupported();
  }

  /** Wstrzyknij wcześniejszą historię (ciągłość rozmowy po ponownym otwarciu). */
  seedHistory(msgs: Msg[]): void {
    if (Array.isArray(msgs) && msgs.length) this.history = msgs.slice(-40);
  }

  /** Pobierz lub zmień nastawienie rozmowy (swobodna dyskusja ⇄ natychmiastowe wykonanie). */
  getStance(): ConversationStance {
    return this.stance;
  }

  setStance(next: ConversationStance): void {
    this.stance = next;
  }

  /** Bieżąca historia rozmowy (do zapisania ciągłości). */
  getHistory(): Msg[] {
    return this.history.slice();
  }

  /** Wyczyść historię (nowy temat). */
  resetHistory(): void {
    this.history = [];
    this.lastReply = "";
  }

  /** Zmień profil głosu na żywo (np. przełączenie Kapitan Bomba ⇄ Robot). */
  setVoiceTune(v: Partial<Settings>): void {
    this.voiceTune = v;
  }

  /** Zmień instrukcję stylu/persony na żywo bez zrywania sesji ani utraty historii. */
  setSystemSuffix(suffix?: string): void {
    this.systemSuffix = suffix;
  }

  /** Zmień aktywną personę (dostosowuje prozodię rate/pitch dla głosów neuronowych). */
  setPersona(persona: LivePersona): void {
    this.persona = persona;
  }

  /** Włącz / wyłącz hands-free akustyczne przerywanie głosem podczas mówienia. */
  setHandsFreeBargeIn(enabled: boolean): void {
    this.handsFreeBargeIn = Boolean(enabled);
    if (!this.handsFreeBargeIn) this.acousticBargeMonitor?.stop();
  }

  /** Włącz / wyłącz subtelne sygnały akustyczne WebAudio. */
  setEarcons(enabled: boolean): void {
    this.earconsEnabled = Boolean(enabled);
  }

  /** Nadpisz głos neuronowy Colab (np. pl-PL-MarekNeural / pl-PL-ZofiaNeural) bez restartu sesji. */
  setVoiceOverride(voice: string): void {
    this.voiceOverride = String(voice || "").trim();
  }

  private startBargeInMonitor(): void {
    if (!this.handsFreeBargeIn || this.muted || this.closed || !this.wantListen) return;
    if (!this.acousticBargeMonitor) {
      this.acousticBargeMonitor = new AcousticBargeInMonitor(() => {
        if (!this.closed) this.interrupt();
      });
    }
    this.acousticBargeMonitor.start();
  }

  private stopBargeInMonitor(): void {
    this.acousticBargeMonitor?.stop();
  }

  /** Prawdziwe wyciszenie mikrofonu (zatrzymuje nasłuch STT i wstrzymuje auto-restart aż do odciszenia). */
  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    if (this.muted) {
      if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
      this.stopBargeInMonitor();
      this.listener?.stop();
    } else if (!this.closed && this.wantListen && !this.processing) {
      this.listenOnce();
    }
  }

  /** Natychmiastowy synchroniczny Kill-Switch: przerywa OMNI-PILOT, Sentinela, cele, strumień LLM i TTS. */
  private triggerKillSwitch(): void {
    this.turnSeq += 1;
    try { this.activeAbort?.abort(); } catch { /* ignore */ }
    this.activeAbort = null;
    this.activePipeline?.cancel();
    this.activePipeline = null;
    this.stopBargeInMonitor();
    abortOmniPilot();
    stopOmniSentinel("Przerwano komendą głosową STOP.");
    stopAllGoals();
    stopSpeaking();
    playLiveCue("barge_in", this.earconsEnabled);
    if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
    this.onCaption("⏹ Zatrzymano wszystko (OMNI-PILOT / Strażnik / Cele). Słucham dalej.");
    this.onState("listening");
  }

  start(): void {
    if (!ConversationLoop.supported()) {
      // Niezawodność: brak STT NIE wyłącza rozmowy — zostaje tor tekstowy (say()).
      this.onState("error", "Mowa niedostępna na tym urządzeniu — wpisz wiadomość poniżej, a JARVIS odpowie na głos.");
      return;
    }
    this.wantListen = true;
    playLiveCue("connected", this.earconsEnabled);
    if (!this.muted) this.listenOnce();
  }

  /** Tor tekstowy / hybrydowy / wizyjny (iskry, klawiatura, kamera): idzie tą samą drogą co usłyszane. */
  say(text: string, opts?: { image?: { data: string; mediaType: string } }): void {
    const t = (text || "").trim();
    if (this.closed || !t) return;
    // Kill-Switch działa NATYCHMIAST nawet podczas aktywnego wykonywania polecenia!
    if (parseBossMeta(t) === "stop") {
      this.triggerKillSwitch();
      this.processing = false;
      return;
    }
    if (this.processing) {
      // Jeśli użytkownik wysyła nową wiadomość podczas mówienia — płynnie przerwij poprzednią i odpowiedz!
      this.interrupt();
      this.processing = false;
    }
    this.processing = true;
    this.listener?.stop();
    void this.handle(t, opts?.image);
  }

  private listenOnce(): void {
    if (this.closed || this.muted) return;
    let fatalErr = false;
    this.onState("listening");
    this.listener = createListener({
      wakeWord: false,
      onInterim: (t) => { if (t) this.onCaption("🗣 " + t); },
      onFinal: (t) => {
        if (this.closed || this.muted) return;
        const clean = t.trim();
        if (!clean) return;
        if (parseBossMeta(clean) === "stop") {
          this.triggerKillSwitch();
          this.processing = false;
          if (!this.closed && this.wantListen && !this.muted) this.listenOnce();
          return;
        }
        if (this.processing) return;
        this.processing = true;
        void this.handle(clean);
      },
      onError: (msg) => {
        fatalErr = true;
        if (!this.closed && !this.muted) this.onState("error", msg);
      },
      onEnd: () => {
        // Cisza / koniec frazy bez treści — wznawiaj nasłuch (z blokadą pętli przy błędzie fatalnym).
        if (!fatalErr && !this.closed && !this.processing && !this.muted) {
          if (this.restartTimer) clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            this.listenOnce();
          }, 300);
        }
      },
    });
    this.listener.start();
  }

  private async handle(text: string, explicitImage?: { data: string; mediaType: string }): Promise<void> {
    this.listener?.stop();
    const myTurn = ++this.turnSeq;
    const userTurnId = `u_${myTurn}_${Date.now()}`;
    const assistantTurnId = `a_${myTurn}_${Date.now()}`;

    const cleanIncoming = String(text || "").trim();
    if (cleanIncoming && hasAnyInAppPopupOpen()) {
      try {
        const popupRes = await tryResolveInAppPopupByVoice(cleanIncoming);
        if (popupRes.handled) {
          const ack = popupRes.message || (popupRes.approved ? "Zatwierdzone." : "Anulowane.");
          this.onCaption("✓ " + ack);
          this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: ack });
          try {
            await speak(ack, { ...store.settings, speak: true, ...this.voiceTune });
          } catch {
            /* brak głosu */
          }
          this.processing = false;
          if (!this.closed && this.wantListen && !this.muted) {
            playLiveCue("listening", this.earconsEnabled);
            this.listenOnce();
          }
          return;
        }
      } catch {
        /* fallback do zwykłej ścieżki */
      }
    }

    // Sprawdź natychmiastowe komendy sterowania głosem w trakcie rozmowy (zmiana głosu, tempa, persony, zapamiętaj)
    const liveIntent = detectLiveVoiceIntent(text);
    const attachedImage = explicitImage || this.opts.captureFrame?.() || undefined;
    if (attachedImage) playLiveCue("vision", this.earconsEnabled);

    this.onCaption(attachedImage ? `📷🗣 ${text}` : "🗣 " + text);
    this.opts.onTurn?.({ id: userTurnId, role: "user", text, hasVision: Boolean(attachedImage) });
    try { if (!isIncognitoActive()) autoCaptureLiveMemoryFact(text); } catch { /* ignore */ }

    // Natychmiastowe sterowanie myszką/kursorem/oknami na Desktopie (< 30 ms, 0 zł, bez blokad zgody w UNRESTRICTED)
    if (isDesktop() && (!liveIntent || liveIntent.type !== "vision_look")) {
      try {
        const { executeOmniVoiceCommand } = await import("./omniPilot");
        const omni = await executeOmniVoiceCommand(text);
        if (omni.handled) {
          const spokenAck = omni.spokenText || omni.text || "Gotowe.";
          this.onState("speaking");
          this.onCaption(omni.text || spokenAck);
          this.lastReply = spokenAck;
          this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: omni.text || spokenAck });
          try {
            await speak(spokenAck, { ...store.settings, speak: true, ...this.voiceTune });
          } catch {
            /* brak głosu */
          }
          this.processing = false;
          if (!this.closed && this.wantListen && !this.muted) {
            playLiveCue("listening", this.earconsEnabled);
            this.listenOnce();
          }
          return;
        }
      } catch {
        /* fallback do standardowego routingu LLM */
      }
    }

    if (liveIntent && liveIntent.type !== "vision_look") {
      let spokenAck = liveIntent.reply;
      if (liveIntent.type === "switch_voice") {
        this.voiceOverride = liveIntent.voice;
        store.setSettings?.({ colabTtsVoice: liveIntent.voice });
      } else if (liveIntent.type === "adjust_speed") {
        const curRate = Number(store.settings?.voiceRate || 1.0);
        const nextRate =
          liveIntent.delta === "reset"
            ? 1.0
            : Math.round(Math.max(0.8, Math.min(1.35, curRate + liveIntent.delta)) * 100) / 100;
        store.setSettings?.({ voiceRate: nextRate });
      } else if (liveIntent.type === "switch_persona") {
        this.persona = liveIntent.persona;
        store.setSettings?.({ liveVoicePersona: liveIntent.persona });
      } else if (liveIntent.type === "set_pacing") {
        store.setSettings?.({ liveVoicePacing: liveIntent.pacing });
      } else if (liveIntent.type === "toggle_unfiltered") {
        store.setSettings?.({
          unfilteredLocal: liveIntent.enabled,
          ...(liveIntent.enabled ? { freeMode: false } : {}),
        });
      } else if (liveIntent.type === "volume_control") {
        try {
          const { saControlVolume, systemActionsAvailable } = await import("./systemActions");
          if (systemActionsAvailable()) {
            await saControlVolume({
              action: liveIntent.action,
              stream: liveIntent.stream,
              percent: liveIntent.percent,
            });
          } else if (isDesktop()) {
            const { volumePc } = await import("./desktop");
            const deskAct =
              liveIntent.action === "mute" || liveIntent.action === "silent"
                ? "mute"
                : liveIntent.action === "up"
                  ? "up"
                  : liveIntent.action === "down"
                    ? "down"
                    : String(liveIntent.percent ?? 50);
            await volumePc(deskAct);
          }
        } catch {
          /* ignore volume fallback */
        }
      } else if (liveIntent.type === "switch_provider") {
        try {
          const { validateAndApplyJarvisSettings } = await import("./selfManifest");
          const res = validateAndApplyJarvisSettings(
            {
              provider: liveIntent.provider,
              ...(liveIntent.model ? { model: liveIntent.model } : {}),
            },
            "voice:live-intent",
          );
          if (!res.ok) spokenAck = res.summary;
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "set_autonomy") {
        try {
          const { validateAndApplyJarvisSettings } = await import("./selfManifest");
          validateAndApplyJarvisSettings({ autonomyProfile: liveIntent.profile }, "voice:live-intent");
          if (liveIntent.profile === "FULL" || String(liveIntent.profile) === "UNRESTRICTED") {
            store.setSettings?.({ requireConsentAlways: false });
          }
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "toggle_background") {
        try {
          const { saSetBackgroundMode, systemActionsAvailable } = await import("./systemActions");
          if (systemActionsAvailable()) {
            await saSetBackgroundMode(liveIntent.enabled);
          } else {
            store.setSettings?.({ wakeWord: liveIntent.enabled, backgroundWake: liveIntent.enabled });
          }
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "flashlight_control") {
        try {
          const { saToggleFlashlight } = await import("./systemActions");
          spokenAck = await saToggleFlashlight(liveIntent.on);
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "read_sms_now") {
        try {
          const { saReadSms } = await import("./systemActions");
          const rawSms = await saReadSms({ limit: 3, box: "inbox", query: liveIntent.query });
          spokenAck = formatForSpokenPolish(rawSms, 5) || rawSms;
          this.history.push({ role: "assistant", content: rawSms });
        } catch {
          spokenAck = "Nie udało się odczytać SMS-ów na tym urządzeniu.";
        }
      } else if (liveIntent.type === "open_app_now") {
        try {
          const { saOpenApp, systemActionsAvailable } = await import("./systemActions");
          if (systemActionsAvailable()) {
            spokenAck = await saOpenApp(liveIntent.appName);
          } else if (isDesktop()) {
            const { launchApp } = await import("./desktop");
            spokenAck = await launchApp(liveIntent.appName);
          } else {
            spokenAck = "Otwieranie aplikacji po nazwie działa w aplikacji Android lub na komputerze.";
          }
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "phone_search_now") {
        try {
          const { saSearchOnPhone, systemActionsAvailable } = await import("./systemActions");
          if (systemActionsAvailable()) {
            spokenAck = await saSearchOnPhone(liveIntent.query);
          } else {
            const { openUrl } = await import("./deviceControl");
            await openUrl(`https://www.google.com/search?q=${encodeURIComponent(liveIntent.query)}`);
          }
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "rollback_settings") {
        try {
          const { rollbackJarvisSettings } = await import("./selfManifest");
          spokenAck = rollbackJarvisSettings().summary;
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "quick_task_add") {
        try {
          store.setData?.((d) => {
            d.tasks = d.tasks || [];
            d.tasks.unshift({
              id: `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              title: liveIntent.title,
              done: false,
              priority: false,
              createdAt: Date.now(),
            });
          });
        } catch {
          /* ignore */
        }
      } else if (liveIntent.type === "remember_fact") {
        try {
          store.setData?.((d) => {
            d.memory = d.memory || [];
            const now = Date.now();
            d.memory.push({
              id: `live_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              key: `live_${now.toString(36)}`,
              value: liveIntent.fact,
              createdAt: now,
              updatedAt: now,
            });
          });
        } catch {
          /* ignore */
        }
      }
      this.opts.onVoiceIntent?.(liveIntent);
      this.onState("speaking");
      this.onCaption(spokenAck);
      this.lastReply = spokenAck;
      this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: spokenAck });
      try {
        await speak(spokenAck, { ...store.settings, speak: true, ...this.voiceTune });
      } catch {
        /* brak głosu */
      }
      this.processing = false;
      if (!this.closed && this.wantListen && !this.muted) {
        playLiveCue("listening", this.earconsEnabled);
        this.listenOnce();
      }
      return;
    }

    // Przełącznik nastawienia: „przestań dyskutować, tylko zrób…” ⇄ „pogadajmy na luzie”
    const stanceCmd = parseVoiceStanceOverride(text);
    if (stanceCmd.switchedTo) {
      this.stance = stanceCmd.switchedTo;
      this.opts.onStanceChanged?.(this.stance);
      if (stanceCmd.pureSwitch) {
        this.onState("speaking");
        this.onCaption(stanceCmd.ackPl);
        this.lastReply = stanceCmd.ackPl;
        this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: stanceCmd.ackPl });
        try { await speak(stanceCmd.ackPl, { ...store.settings, speak: true, ...this.voiceTune }); } catch { /* brak głosu */ }
        this.processing = false;
        if (!this.closed && this.wantListen && !this.muted) this.listenOnce();
        return;
      }
      if (stanceCmd.strippedCommand) {
        text = stanceCmd.strippedCommand;
      }
    }

    // 🕶 Czarna skrzynka: „dlaczego/jak to zrobiłeś?" → wyjaśnij ostatnie działanie bez modelu.
    if (this.opts.insight && isExplainRequest(text) && this.lastTrace) {
      const e = explainTrace(this.lastTrace);
      this.onState("speaking");
      this.onCaption(e);
      this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: e });
      try { await speak(e, { ...store.settings, speak: true, ...this.voiceTune }); } catch { /* brak głosu */ }
      this.processing = false;
      if (!this.closed && this.wantListen && !this.muted) this.listenOnce();
      return;
    }
    // ⚡ META-rozkazy bez modelu (natychmiast, pewnie): stop/stój/przerwij/anuluj, powtórz.
    const meta = parseBossMeta(text);
    if (meta === "stop") {
      this.triggerKillSwitch();
      this.processing = false;
      if (!this.closed && this.wantListen && !this.muted) this.listenOnce();
      return;
    }
    if (meta === "repeat") {
      const r = this.lastReply.trim() || "Nie mam jeszcze nic do powtórzenia.";
      this.onState("speaking");
      this.onCaption(r);
      this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: r });
      try { await speak(r, { ...store.settings, speak: true, ...this.voiceTune }); } catch { /* brak głosu */ }
      this.processing = false;
      if (!this.closed && this.wantListen && !this.muted) this.listenOnce();
      return;
    }

    playLiveCue("thinking", this.earconsEnabled);
    this.onState("thinking");
    // Usuń stare obrazy base64 z wcześniejszych tur, by nie puchła pamięć kontekstu.
    for (const prev of this.history) {
      if (prev.image) delete prev.image;
    }
    this.history.push(attachedImage ? { role: "user", content: text, image: attachedImage } : { role: "user", content: text });
    // Pamięć decyzji: jeśli padło ustalenie/zobowiązanie — zapamiętaj na przyszłe sesje (chyba że Incognito).
    if (this.opts.captureDecisions && !isIncognitoActive()) {
      const d = detectDecision(text);
      if (d) recordBossDecision(d.due ? `${d.statement} (termin: ${d.due})` : d.statement);
    }

    const colabActive = store.settings?.provider === "modal" && isColabTunnelUrl(store.settings?.modalUrl);
    const useProgressive = Boolean(this.opts.progressiveTts && !this.opts.verify && !this.opts.insight);
    const defaultStallMs = 6_500;

    // Watchdog czasu: gdy myślenie się przeciąga i nie ma jeszcze tokenów, daj sygnał (bez zagłuszania realnej mowy).
    let stalled = false;
    let firstTokenAt: number | null = null;
    let firstAudioAt: number | null = null;
    let activeTtsEngine: string | undefined;
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      if (this.closed || myTurn !== this.turnSeq || firstTokenAt !== null) return;
      stalled = true;
      const m = colabActive
        ? "Serwer Google Colab GPU jeszcze myśli nad odpowiedzią — za chwilę usłyszysz wynik."
        : "Pracuję nad tym dłużej niż zwykle — już wracam z wynikiem.";
      this.onCaption("⏳ " + m);
      this.opts.onStatus?.(m);
      if (!useProgressive) {
        void speak(m, { ...store.settings, speak: true, ...this.voiceTune }).catch(() => {});
      }
    }, this.opts.stallMs && this.opts.stallMs > 0 ? this.opts.stallMs : defaultStallMs);

    const t0 = Date.now();
    const abortCtrl = new AbortController();
    this.activeAbort = abortCtrl;

    // Bezszwowa kolejka progresywnego TTS z równoległym prefetchem audio (wczesna 1. klauzula po ~20–46 znakach, 0 ms przerw!).
    const sentenceChunker = useProgressive
      ? new LiveSentenceStreamChunker({ firstChunkMaxChars: 46, firstClauseMinChars: 20, maxChunkChars: 210 })
      : null;
    let prevStreamText = "";
    let spokeProgressively = false;
    const baseProsody = resolveLiveProsody(this.persona, Number(store.settings?.voiceRate || 1.0));
    const userVibe = detectUserConversationalVibe(text);
    const epistemicCue = buildVoiceEpistemicCue(text, 200);
    const prosody = {
      ...baseProsody,
      rate: Math.round(Math.max(0.75, Math.min(1.4, baseProsody.rate * userVibe.rateMult)) * 100) / 100,
      pitchHz: Math.max(-10, Math.min(10, baseProsody.pitchHz + userVibe.pitchDelta)),
    };
    let resumeBriefingBlock = "";
    if (detectResumeWorkIntent(text)) {
      try {
        const brief = await buildResumeWorkBriefing();
        if (brief.hasWorkToResume && brief.summaryText) {
          resumeBriefingBlock = `KONTYNUACJA WCZORAJSZEJ PRACY (aktywny stan z pamięci zadań — nie wykonuj drugi raz kroków oznaczonych jako ukończone):\n${brief.summaryText}`;
        }
      } catch {
        /* ignore resume helper error */
      }
    }
    const turnSystemSuffix = [
      this.systemSuffix,
      buildStanceSystemDirective(this.stance),
      this.stance === "execute_now" ? "" : userVibe.promptCue,
      epistemicCue ? `TAKTYKA ODPOWIEDZI: ${epistemicCue}` : "",
      resumeBriefingBlock,
    ]
      .filter(Boolean)
      .join("\n") || undefined;
    const ttsSettings: Settings = { ...store.settings, speak: true, voiceRate: prosody.rate, ...this.voiceTune };
    const neuralRes = useProgressive ? resolveLiveNeuralSynthesizer(ttsSettings, prosody, this.voiceOverride) : null;
    const pipeline = useProgressive
      ? new ProgressiveSpeechPipeline({
          synth: neuralRes?.synth || null,
          engineName: neuralRes?.engine,
          prepareText: (raw) => shapePolishForNeuralTts(formatForSpokenPolish(raw, 2)),
          fallbackSpeak: async (sentence) => {
            if (this.closed || myTurn !== this.turnSeq) return;
            await speak(sentence, ttsSettings, { systemOverride: true });
          },
          onFirstAudio: (engineName) => {
            if (firstAudioAt === null) firstAudioAt = Date.now();
            activeTtsEngine = engineName;
          },
        })
      : null;
    if (pipeline) this.activePipeline = pipeline;

    const enqueueProgressiveSentence = (rawSentence: string) => {
      const spokenPart = formatForSpokenPolish(rawSentence, 2).trim();
      if (!spokenPart || this.closed || myTurn !== this.turnSeq || !pipeline) return;
      if (!spokeProgressively) {
        spokeProgressively = true;
        if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
        this.onState("speaking");
        this.bargeIn.beginSpeaking();
        this.startBargeInMonitor();
      }
      pipeline.push(spokenPart);
    };

    try {
      // OMNI-PILOT (desktop Linux/Windows): pełne sterowanie kursorem, wizją i oknami również w BossMode / LiveOverlay.
      if (isDesktop()) {
        const omni = await executeOmniVoiceCommand(text);
        if (omni.handled) {
          if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
          const outText = omni.text || "Gotowe.";
          const spoken = omni.spokenText || outText;
          this.history.push({ role: "assistant", content: outText });
          this.lastReply = spoken;
          this.onCaption(outText);
          this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: outText });
          this.onState("speaking");
          if (stalled) stopSpeaking();
          this.bargeIn.beginSpeaking();
          this.startBargeInMonitor();
          try {
            await speak(spoken, ttsSettings);
          } finally {
            this.stopBargeInMonitor();
            this.bargeIn.endSpeaking();
          }
          return;
        }
      }
      // Trwałe cele wieloetapowe (voiceCognition → agentPlanner → goalRuntime) w pętli głosowej.
      const goalCmd = await handleVoiceOrChatGoalCommand(text);
      if (goalCmd.handled) {
        if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
        const outText = goalCmd.text || "Gotowe.";
        const spoken = goalCmd.spokenText || shortenForVoice(outText);
        this.history.push({ role: "assistant", content: outText });
        this.lastReply = spoken;
        this.onCaption(outText);
        this.opts.onTurn?.({ id: assistantTurnId, role: "assistant", text: outText });
        this.onState("speaking");
        if (stalled) stopSpeaking();
        this.bargeIn.beginSpeaking();
        this.startBargeInMonitor();
        try {
          await speak(spoken, ttsSettings);
        } finally {
          this.stopBargeInMonitor();
          this.bargeIn.endSpeaking();
        }
        return;
      }

      const activeModelHint = store.settings?.model && store.settings.model !== "auto" ? store.settings.model : undefined;
      let reply = await askJarvis(
        this.history.slice(-32),
        (fullStreamed) => {
          if (this.closed || myTurn !== this.turnSeq) return;
          if (!fullStreamed) {
            // Reset strumienia przy retry/failoverze
            prevStreamText = "";
            return;
          }
          if (firstTokenAt === null) {
            firstTokenAt = Date.now();
            if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
          }
          const delta = fullStreamed.startsWith(prevStreamText)
            ? fullStreamed.slice(prevStreamText.length)
            : fullStreamed;
          prevStreamText = fullStreamed;
          this.onCaption(fullStreamed.slice(-340));
          this.opts.onTurn?.({
            id: assistantTurnId,
            role: "assistant",
            text: fullStreamed,
            streaming: true,
            model: activeModelHint,
          });
          if (sentenceChunker && delta) {
            const ready = sentenceChunker.push(delta);
            for (const s of ready) enqueueProgressiveSentence(s);
          }
        },
        (statusMsg) => {
          if (this.closed || myTurn !== this.turnSeq) return;
          this.opts.onStatus?.(statusMsg);
          if (statusMsg) this.onCaption(statusMsg);
        },
        turnSystemSuffix,
        this.prefer,
        { voiceMode: true, signal: abortCtrl.signal },
      );

      if (this.closed || myTurn !== this.turnSeq) {
        pipeline?.cancel();
        this.stopBargeInMonitor();
        if (spokeProgressively) this.bargeIn.endSpeaking();
        this.opts.onTurn?.({
          id: assistantTurnId,
          role: "assistant",
          text: prevStreamText || reply.text,
          interrupted: true,
          model: reply.model || activeModelHint,
          via: reply.via,
        });
        return;
      }

      // Samoweryfikacja + eskalacja: trudne zadanie sprawdza drugi, mocniejszy przebieg.
      let verify: VerifyResult = "none";
      if (this.opts.verify && needsVerification(text)) {
        this.onCaption("🔎 Sprawdzam wynik…");
        const v = await verifyAndCorrect(text, reply.text);
        verify = v.corrected ? "fixed" : "pass";
        if (v.corrected) reply = { ...reply, text: v.text };
      }
      if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
      this.history.push({ role: "assistant", content: reply.text });

      const totalMs = Math.max(1, Date.now() - t0);
      const ttftMs = firstTokenAt !== null ? Math.max(1, firstTokenAt - t0) : totalMs;
      const emitMetrics = () => {
        this.opts.onMetrics?.({
          model: reply.model || activeModelHint,
          via: reply.via,
          ttftMs,
          ttfaMs: firstAudioAt !== null ? Math.max(1, firstAudioAt - t0) : undefined,
          totalMs,
          ttsEngine: activeTtsEngine || neuralRes?.engine,
          fellBack: Boolean(reply.fellBack),
          fallbackReason: reply.fellBackReason || null,
        });
      };
      emitMetrics();

      // Failover widoczny tak jak w czacie tekstowym: BossMode i LiveOverlay (silnik „loop")
      // dzielą tę pętlę, więc jedna poprawka ujawnia zapasowy mózg w obu miejscach.
      const announceFallback = shouldAnnounceFallback(this.lastFallbackVia, reply);
      this.lastFallbackVia = reply.fellBack && reply.via ? reply.via : null;
      const notice = fallbackNotice(reply);
      if (notice && announceFallback) toast(notice);

      this.opts.onTurn?.({
        id: assistantTurnId,
        role: "assistant",
        text: reply.text,
        streaming: false,
        model: reply.model || activeModelHint,
        via: reply.via,
      });

      // Jeśli już mówimy progresywnie (zdanie po zdaniu z prefetchem), dokończ ogon bufora i poczekaj na wybrzmienie.
      if (useProgressive && sentenceChunker && pipeline && spokeProgressively) {
        const tail = sentenceChunker.flush();
        for (const s of tail) enqueueProgressiveSentence(s);
        this.lastReply = formatForSpokenPolish(reply.text, 6) || reply.text;
        this.onCaption(reply.text.slice(-340));
        try {
          await pipeline.finish();
          emitMetrics();
        } finally {
          this.stopBargeInMonitor();
          this.bargeIn.endSpeaking();
        }
        return;
      }

      // 🧭 Insight / krótka odpowiedź / klasyczny tor: sformatuj pod naturalną mowę i wypowiedz (z prefetchem jeśli używany).
      const maxSentences = this.stance === "execute_now" ? 2 : (this.opts.maxSpokenSentences ?? (useProgressive ? 12 : 4));
      const maxChars = this.stance === "execute_now" ? 320 : (this.opts.maxSpokenChars ?? (useProgressive ? 1800 : 520));
      const baseSpoken = formatForSpokenPolish(reply.text, maxSentences) || reply.text;
      let spoken = baseSpoken.length > maxChars ? shortenForVoice(baseSpoken, maxChars) : baseSpoken;
      if (this.opts.insight) {
        const conf = confidencePct(reply.text, verify);
        const caution = confidencePreface(conf, isRiskyCommand(text));
        const next = predictNext(text);
        this.lastTrace = {
          brain: providerShortName(reply.via || this.prefer?.provider || "auto"),
          verify, conf, ms: totalMs, tools: reply.tools || [],
        };
        spoken = [caution, spoken, next ? `Mogę też: ${next}. Powiedz „tak”.` : ""].filter(Boolean).join(" ");
      }

      this.lastReply = spoken; // zapamiętaj do meta-rozkazu „powtórz"
      const voiceLine = announceFallback ? fallbackVoiceLine(reply) : null;
      if (voiceLine) spoken = `${voiceLine} ${spoken}`;
      this.onCaption(spoken);
      this.onState("speaking");
      if (stalled) stopSpeaking(); // ucisz „jeszcze pracuję”, zanim podasz wynik
      this.bargeIn.beginSpeaking();
      this.startBargeInMonitor();
      try {
        if (pipeline && neuralRes) {
          pipeline.push(spoken);
          await pipeline.finish();
          emitMetrics();
        } else {
          if (firstAudioAt === null) firstAudioAt = Date.now();
          emitMetrics();
          await speak(spoken, ttsSettings);
        }
      } finally {
        this.stopBargeInMonitor();
        this.bargeIn.endSpeaking();
      }
    } catch (e) {
      if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
      pipeline?.cancel();
      this.stopBargeInMonitor();
      if (spokeProgressively) this.bargeIn.endSpeaking();
      // Świadome przerwanie przez użytkownika (Barge-In / Stop) — nie jest błędem!
      if (myTurn !== this.turnSeq || abortCtrl.signal.aborted) {
        if (prevStreamText) {
          this.history.push({ role: "assistant", content: prevStreamText });
          this.opts.onTurn?.({
            id: assistantTurnId,
            role: "assistant",
            text: prevStreamText,
            interrupted: true,
          });
        } else {
          this.history.pop();
        }
        return;
      }
      this.history.pop(); // zdejmij nieodpowiedzianą wiadomość użytkownika — historia musi zostać sparowana
      this.onState("error", e instanceof Error ? e.message : String(e));
    } finally {
      if (this.activeAbort === abortCtrl) this.activeAbort = null;
      if (this.activePipeline === pipeline) this.activePipeline = null;
      this.stopBargeInMonitor();
      this.opts.onStatus?.(null);
      this.processing = false;
      // Wznów nasłuch tylko w trybie głosowym i gdy mikrofon nie jest wyciszony.
      if (!this.closed && this.wantListen && !this.muted) {
        playLiveCue("listening", this.earconsEnabled);
        this.listenOnce();
      }
    }
  }

  /** Full-duplex barge-in: przekaż próbkę energii mikrofonu (RMS 0..1) podczas mówienia JARVIS-a. */
  feedMicLevel(rms: number): boolean {
    return this.bargeIn.feedMicLevel(rms);
  }

  /** Natychmiast przerwij wypowiedź lub generowanie JARVIS-a (barge-in) i wróć do nasłuchu. */
  interrupt(): void {
    this.turnSeq += 1;
    try { this.activeAbort?.abort(); } catch { /* ignore */ }
    this.activeAbort = null;
    this.activePipeline?.cancel();
    this.activePipeline = null;
    this.stopBargeInMonitor();
    if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
    this.bargeIn.interrupt();
  }

  stop(): void {
    this.closed = true;
    this.turnSeq += 1;
    try { this.activeAbort?.abort(); } catch { /* ignore */ }
    this.activeAbort = null;
    this.activePipeline?.cancel();
    this.activePipeline = null;
    this.stopBargeInMonitor();
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
    if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
    this.bargeIn.endSpeaking();
    this.listener?.stop();
    stopSpeaking();
    this.onState("closed");
  }
}
