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
import { stopAllGoals } from "./goalControl";
import { toast } from "./toast";
import { parseBossMeta } from "./boss";
import { formatForSpokenPolish } from "./soulModes";
import { recordCorrectionLesson } from "./sleepCompute";
import { handleVoiceOrChatGoalCommand, shortenForVoice } from "./goalVoiceBridge";
import { LiveSentenceStreamChunker } from "./liveConversationIntelligence";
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
}

export interface ConversationLoopMetrics {
  model?: string;
  via?: ProviderId;
  ttftMs: number;
  totalMs: number;
  fellBack: boolean;
  fallbackReason?: string | null;
}

export interface ConversationLoopOptions {
  verify?: boolean;
  captureDecisions?: boolean;
  stallMs?: number;
  insight?: boolean;
  /** Strumieniuj mowę zdanie po zdaniu w trakcie generowania (3-5x szybszy start głosu na GPU/chmurze). */
  progressiveTts?: boolean;
  /** Limit zdań / znaków w pojedynczej odpowiedzi głosowej (domyślnie 3 zdania w BossMode, 6 w trybie Live). */
  maxSpokenSentences?: number;
  maxSpokenChars?: number;
  onStatus?: (status: string | null) => void;
  onTurn?: (turn: ConversationLoopTurnEvent) => void;
  onMetrics?: (metrics: ConversationLoopMetrics) => void;
}

// Rozmowa na żywo niezależna od Gemini Live: nasłuch (STT) → JARVIS (dowolny
// dostawca, w tym Google Colab GPU) → strumieniowy głos (TTS) → znów nasłuch,
// z prawdziwym wyciszeniem (Mute) i natychmiastowym przerwaniem (Barge-In).
export class ConversationLoop {
  private listener: VoiceListener | null = null;
  private history: Msg[] = [];
  private closed = false;
  private processing = false;
  private muted = false;
  private wantListen = false; // czy wznawiać nasłuch (tryb głosowy); w trybie tekstowym false
  private turnSeq = 0; // monotoniczny licznik tur — natychmiast unieważnia kolejki TTS po barge-in
  private activeAbort: AbortController | null = null;
  private readonly bargeIn = new BargeInController({
    onInterrupt: () => {
      this.turnSeq += 1;
      try { this.activeAbort?.abort(); } catch { /* ignore */ }
      this.activeAbort = null;
      stopSpeaking();
      try { recordCorrectionLesson("", true); } catch { /* best-effort */ }
      if (!this.closed) {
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
  ) {}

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
    if (Array.isArray(msgs) && msgs.length) this.history = msgs.slice(-16);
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

  /** Prawdziwe wyciszenie mikrofonu (zatrzymuje nasłuch STT i wstrzymuje auto-restart aż do odciszenia). */
  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    if (this.muted) {
      if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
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
    abortOmniPilot();
    stopOmniSentinel("Przerwano komendą głosową STOP.");
    stopAllGoals();
    stopSpeaking();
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
    if (!this.muted) this.listenOnce();
  }

  /** Tor tekstowy (fallback / iskry rozmowy): wpisane polecenie idzie tą samą drogą co usłyszane. */
  say(text: string): void {
    const t = (text || "").trim();
    if (this.closed || !t) return;
    // Kill-Switch działa NATYCHMIAST nawet podczas aktywnego wykonywania polecenia!
    if (parseBossMeta(t) === "stop") {
      this.triggerKillSwitch();
      this.processing = false;
      return;
    }
    if (this.processing) return;
    this.processing = true;
    this.listener?.stop();
    void this.handle(t);
  }

  private listenOnce(): void {
    if (this.closed || this.muted) return;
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
        if (!this.closed && !this.muted) this.onState("error", msg);
      },
      onEnd: () => {
        // Cisza / koniec frazy bez treści — wznawiaj nasłuch (z czystym uchwytem timera).
        if (!this.closed && !this.processing && !this.muted) {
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

  private async handle(text: string): Promise<void> {
    this.listener?.stop();
    const myTurn = ++this.turnSeq;
    const userTurnId = `u_${myTurn}_${Date.now()}`;
    const assistantTurnId = `a_${myTurn}_${Date.now()}`;
    this.onCaption("🗣 " + text);
    this.opts.onTurn?.({ id: userTurnId, role: "user", text });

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

    this.onState("thinking");
    this.history.push({ role: "user", content: text });
    // Pamięć decyzji: jeśli padło ustalenie/zobowiązanie — zapamiętaj na przyszłe sesje.
    if (this.opts.captureDecisions) {
      const d = detectDecision(text);
      if (d) recordBossDecision(d.due ? `${d.statement} (termin: ${d.due})` : d.statement);
    }

    const colabActive = store.settings?.provider === "modal" && isColabTunnelUrl(store.settings?.modalUrl);
    const useProgressive = Boolean(this.opts.progressiveTts && !this.opts.verify && !this.opts.insight);
    const defaultStallMs = colabActive || useProgressive ? 16_000 : 9000;

    // Watchdog czasu: gdy myślenie się przeciąga i nie ma jeszcze tokenów, daj sygnał (bez zagłuszania realnej mowy).
    let stalled = false;
    let firstTokenAt: number | null = null;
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

    // Kolejka progresywnego TTS (mówi zdanie #1, gdy model generuje kolejne zdania!).
    const sentenceChunker = useProgressive ? new LiveSentenceStreamChunker({ firstChunkMaxChars: 105, maxChunkChars: 220 }) : null;
    let prevStreamText = "";
    let spokeProgressively = false;
    let speechChain: Promise<void> = Promise.resolve();
    const ttsSettings = { ...store.settings, speak: true, ...this.voiceTune };
    const enqueueProgressiveSentence = (rawSentence: string) => {
      const spokenPart = formatForSpokenPolish(rawSentence, 2).trim();
      if (!spokenPart || this.closed || myTurn !== this.turnSeq) return;
      if (!spokeProgressively) {
        spokeProgressively = true;
        if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
        this.onState("speaking");
        this.bargeIn.beginSpeaking();
      }
      speechChain = speechChain.then(async () => {
        if (this.closed || myTurn !== this.turnSeq) return;
        try {
          await speak(spokenPart, ttsSettings);
        } catch {
          /* brak TTS na urządzeniu */
        }
      });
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
          try {
            await speak(spoken, ttsSettings);
          } finally {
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
        try {
          await speak(spoken, ttsSettings);
        } finally {
          this.bargeIn.endSpeaking();
        }
        return;
      }

      const activeModelHint = store.settings?.model && store.settings.model !== "auto" ? store.settings.model : undefined;
      let reply = await askJarvis(
        this.history.slice(-14),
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
        this.systemSuffix,
        this.prefer,
        { voiceMode: true, signal: abortCtrl.signal },
      );

      if (this.closed || myTurn !== this.turnSeq) {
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
      this.opts.onMetrics?.({
        model: reply.model || activeModelHint,
        via: reply.via,
        ttftMs,
        totalMs,
        fellBack: Boolean(reply.fellBack),
        fallbackReason: reply.fellBackReason || null,
      });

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

      // Jeśli już mówimy progresywnie (zdanie po zdaniu), dokończ ogon bufora i poczekaj na koniec kolejki TTS.
      if (useProgressive && sentenceChunker && spokeProgressively) {
        const tail = sentenceChunker.flush();
        for (const s of tail) enqueueProgressiveSentence(s);
        this.lastReply = formatForSpokenPolish(reply.text, 6) || reply.text;
        this.onCaption(reply.text.slice(-340));
        try {
          await speechChain;
        } finally {
          this.bargeIn.endSpeaking();
        }
        return;
      }

      // 🧭 Insight / klasyczny tor: sformatuj pod naturalną mowę i wypowiedz całą odpowiedź.
      const maxSentences = this.opts.maxSpokenSentences ?? (useProgressive ? 6 : 3);
      const maxChars = this.opts.maxSpokenChars ?? (useProgressive ? 720 : 360);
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
      try {
        await speak(spoken, ttsSettings);
      } finally {
        this.bargeIn.endSpeaking();
      }
    } catch (e) {
      if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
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
      this.opts.onStatus?.(null);
      this.processing = false;
      // Wznów nasłuch tylko w trybie głosowym i gdy mikrofon nie jest wyciszony.
      if (!this.closed && this.wantListen && !this.muted) this.listenOnce();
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
    if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
    this.bargeIn.interrupt();
  }

  stop(): void {
    this.closed = true;
    this.turnSeq += 1;
    try { this.activeAbort?.abort(); } catch { /* ignore */ }
    this.activeAbort = null;
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
    if (this.stallTimer) { clearTimeout(this.stallTimer); this.stallTimer = null; }
    this.bargeIn.endSpeaking();
    this.listener?.stop();
    stopSpeaking();
    this.onState("closed");
  }
}
