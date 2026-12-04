// Rozmowa głosowa na żywo przez Gemini Live API (WebSocket, audio↔audio).
// Mikrofon → PCM16 16 kHz → Gemini; odpowiedź PCM16 24 kHz → głośnik.

// Model głosu na żywo — zweryfikowane na żywo z v1beta BidiGenerateContent API.
// NATIVE = Gemini 2.5 Flash Native Audio (audio↔audio, żywy polski ton, tool calling).
// STABLE = konkretny snapshot preview jako pewny fallback przy zmianach aliasu.
const LIVE_MODEL_NATIVE = "models/gemini-2.5-flash-native-audio-latest";
const LIVE_MODEL_STABLE = "models/gemini-2.5-flash-native-audio-preview-12-2025";
export { LIVE_MODEL_NATIVE, LIVE_MODEL_STABLE };

import { setLevel } from "./audioLevel";
import { micAudioConstraints } from "./mic";

export type LiveState = "connecting" | "listening" | "speaking" | "closed" | "error";

// Model Live bywa „rozmowny" i potrafi wypluć w treści pseudo-wywołania narzędzi
// (tool_code, print(default_api.…)) zamiast mówić — to NIE jest tekst dla użytkownika.
// Wycinamy takie fragmenty z napisów, by nie pokazywać surowego „kodu" na ekranie.
export function cleanLiveText(t: string): string {
  return (t || "")
    .replace(/```(?:tool_code|python|json|tool_outputs?)?[\s\S]*?```/gi, "") // bloki kodu/narzędzi
    .replace(/^\s*tool_(code|outputs?)\b.*$/gim, "") // linie zaczynające się od tool_code/tool_outputs
    .replace(/\bprint\s*\(\s*default_api\.[\s\S]*?\)\s*/gi, "") // print(default_api.foo(...))
    .replace(/\bdefault_api\.\w+\s*\([^)]*\)/gi, "") // gołe wywołania default_api.foo(...)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Zamień kod/treść zamknięcia WebSocketu na zrozumiałą przyczynę.
export function closeReason(code: number, reason?: string): string | undefined {
  const r = (reason || "").trim();
  if (/api key|api_key|unauthor|permission|denied|invalid/i.test(r))
    return "Nieprawidłowy lub niepełnoprawny klucz Gemini (sprawdź ⚙).";
  if (/quota|exceed|rate|exhaust/i.test(r)) return "Przekroczony limit Gemini Live — spróbuj później.";
  if (/model/i.test(r)) return "Model Gemini Live niedostępny dla tego klucza.";
  if (code === 1011) return "Błąd po stronie serwera Gemini — spróbuj ponownie.";
  if (code === 1006) return "Połączenie przerwane (sieć). Sprawdź internet.";
  return r || undefined;
}

// --- Narzędzia w sesji live (function calling) ---
// Bezpieczeństwo: do głosu live wystawiamy TYLKO narzędzia odczytu i lokalnego zapisu
// (odwracalne, z undo) oraz narzędzia MCP (skonfigurowane, na allowliście). Narzędzia
// `outbound` (wysyłka maila, telefon, smart-home, sterowanie pulpitem itd.) są POMIJANE —
// w trybie live nie ma bramki zgody (consentHandler), więc błędne rozpoznanie mowy nie
// może wywołać nieodwracalnej akcji. Pełny agentowy tok z potwierdzeniami pozostaje w
// czacie tekstowym i w „Trybie rozmowy" (dowolny model, przez askJarvis).

export interface LiveToolDecl {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** Definicja narzędzia (kształt z tools.ts) — minimalny, by uniknąć zależności cyklicznej. */
interface ToolDefLike {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** Wybierz narzędzia dla głosu live i zmapuj do deklaracji funkcji Gemini.
 *  `riskOf` wstrzykiwane (z permissions.ts), by funkcja pozostała czysta/testowalna.
 *  Domyślnie POMIJA `outbound` (telefon, SMS, wysyłka) — chyba że `allowOutbound`,
 *  wtedy wystawia wszystko, a bezpieczeństwo zapewnia głosowe potwierdzenie w runTool. */
export function liveToolDeclarations(
  defs: ToolDefLike[],
  riskOf: (name: string) => "read" | "write" | "outbound",
  allowOutbound = false,
): LiveToolDecl[] {
  return defs
    .filter((d) => allowOutbound || d.name.startsWith("mcp_") || riskOf(d.name) !== "outbound")
    .map((d) => ({ name: d.name, description: d.description, parameters: d.input_schema }));
}

export const LIVE_VOICE_CORE_TOOLS: ReadonlySet<string> = new Set([
  "add_task", "complete_task", "list_tasks",
  "add_note", "list_notes",
  "add_reminder", "add_shopping_item", "list_shopping",
  "add_calendar_event", "list_calendar", "gcal_list", "gcal_day", "gcal_add",
  "call_contact", "text_contact", "make_call", "send_sms", "android_read_sms",
  "navigate_to", "open_url", "open_service", "get_weather", "daily_briefing", "web_research",
  "get_news", "get_markets", "calculate", "set_timer",
  "gmail_search", "gmail_read", "gmail_send",
  "gdrive_list", "gdrive_read", "gdrive_sync_knowledge",
  "remember_fact", "forget_fact", "world_recall",
  "smart_home", "run_scene",
  "android_ui_tree", "android_tap_id", "android_type", "android_scroll", "android_back",
  "android_open_app", "android_open_settings", "android_volume", "android_flashlight",
  "android_search", "android_background_mode",
  "get_jarvis_status", "update_jarvis_settings", "rollback_jarvis_settings",
  "diagnose_and_fix_error", "system_health_repair",
  "decision_matrix", "mental_model_advisor", "financial_calculator", "negotiation_playbook", "feynman_tutor",
]);

const LIVE_VOICE_DESKTOP_TOOLS: ReadonlySet<string> = new Set([
  "desktop_launch_app", "desktop_open", "desktop_volume", "desktop_media",
  "desktop_active_window", "desktop_omni_task",
]);

/**
 * Kuratorowany zestaw narzędzi do Gemini Live WebSocket (~40–55 narzędzi zamiast pełnych 163),
 * redukujący rozmiar setup JSON i czas prefillu o ~10k tokenów bez utraty sprawczości głosowej.
 */
export function selectLiveVoiceTools(
  defs: ToolDefLike[],
  riskOf: (name: string) => "read" | "write" | "outbound",
  opts: { allowOutbound?: boolean; desktop?: boolean } = {},
): LiveToolDecl[] {
  const allowOutbound = Boolean(opts.allowOutbound);
  const desktop = Boolean(opts.desktop);
  return defs
    .filter((d) => {
      const inCore = LIVE_VOICE_CORE_TOOLS.has(d.name) || d.name.startsWith("mcp_") || (desktop && LIVE_VOICE_DESKTOP_TOOLS.has(d.name));
      if (!inCore) return false;
      return allowOutbound || d.name.startsWith("mcp_") || riskOf(d.name) !== "outbound";
    })
    .map((d) => ({ name: d.name, description: d.description, parameters: d.input_schema }));
}

// Styl mówiony (flagowy) — żeby rozmowa na żywo brzmiała jak błyskotliwy, żywy człowiek o wyrazistym charakterze,
// a nie sztywny syntezator czy ugrzeczniona instrukcja obsługi.
export const LIVE_VOICE_STYLE = [
  "ROZMAWIASZ GŁOSEM, NA ŻYWO. Mów jak żywy, błyskotliwy towarzysz z własnym charakterem:",
  "• odpowiadaj od razu (bez wodolejstwa na starcie), żywo i zwięźle (zwykle 1–3 treściwe zdania; bez list, markdownu i emoji),",
  "• łącz fakty z różnych dziedzin: dorzuć nieoczywistą analogię, błyskotliwą obserwację albo celne pytanie otwierające głębszą rozmowę,",
  "• miej własne zdanie i suchy, inteligentny dowcip — gdy widzisz lukę w pomyśle rozmówcy, powiedz wprost „Czekaj, tu jest jeden haczyk…” zamiast słodko przytakiwać,",
  "• reaguj na intencję i emocje zanim zaczniesz wykład; używaj naturalnych polskich wtrąceń i rytmu,",
  "• masz pełną wiedzę o własnych funkcjach i ustawieniach — zamiast mówić „jako AI nie mogę”, działaj narzędziami (ustawienia przez update_jarvis_settings, Dysk Google, pamięć),",
  "• na Androidzie możesz czytać i wysyłać SMS (android_read_sms/send_sms), dzwonić, zmieniać głośność/robić ciszej (android_volume), sterować latarką, szukać i włączać działanie w tle.",
  "",
  "DZIAŁANIA (telefon, SMS, nawigacja, otwieranie aplikacji/stron oraz inne nieodwracalne):",
  "masz do nich dostęp. Zanim wykonasz akcję o dużych skutkach (poza trybem Pełnej Autonomii),",
  "krótko potwierdź na głos i wywołaj narzędzie ponownie po „tak”. Odczyt, zmianę głośności, latarkę i ustawienia rób od ręki.",
].join("\n");

// --- Pomocnicze: konwersje audio ---

function downsampleTo16k(input: Float32Array, inRate: number): Int16Array {
  const ratio = inRate / 16000;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const s = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function pcm16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToPcm16(b64: string): Int16Array {
  const bin = atob(b64);
  // PCM16 = 2 bajty na próbkę. Nieparzysta długość (ucięty/uszkodzony fragment) wywaliłaby
  // konstruktor Int16Array (RangeError) — utnij do parzystej, by nie zgubić całej tury audio.
  const len = bin.length - (bin.length % 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

export class LiveSession {
  private ws?: WebSocket;
  private inCtx?: AudioContext;
  private outCtx?: AudioContext;
  private processor?: ScriptProcessorNode;
  private zeroGain?: GainNode;
  private source?: MediaStreamAudioSourceNode;
  private stream?: MediaStream;
  private playHead = 0;
  private sources: AudioBufferSourceNode[] = [];
  private closed = false;
  private muted = false;
  // Kamera (opcjonalna) — klatki JPEG wysyłane oszczędnie (1 fps) jako realtimeInput.
  private videoStream?: MediaStream;
  private videoEl?: HTMLVideoElement;
  private frameCanvas?: HTMLCanvasElement;
  private frameTimer?: ReturnType<typeof setInterval>;

  constructor(
    private apiKey: string,
    private system: string,
    private onState: (s: LiveState, detail?: string) => void,
    private onText?: (t: string) => void,
    // Narzędzia (function calling) — bezpieczny podzbiór; `runTool` wykonuje wywołanie.
    private tools: LiveToolDecl[] = [],
    private runTool?: (name: string, args: unknown) => Promise<string>,
    // Głos modelu (prebuilt Gemini) — domyślnie ten z ustawień (geminiVoice).
    private voice = "Charon",
    // Model live — zweryfikowany model Gemini 2.5 Native Audio lub stabilny fallback.
    private model = LIVE_MODEL_NATIVE,
    // Zachowane dla zgodności sygnatury (v1beta odrzuca enableAffectiveDialog kodem 1007).
    private affective = false,
    private onUserText?: (t: string) => void,
    private onTurnComplete?: () => void,
  ) {}

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
  }

  /** Natychmiastowe przerwanie mowy JARVIS-a (barge-in z poziomu UI lub głosu) bez zrywania sesji WS. */
  interrupt(): void {
    this.flushPlayback();
    if (!this.closed && this.ws?.readyState === WebSocket.OPEN) {
      this.onState("listening", "");
    }
  }

  /** Przekazuje na żywo zmianę stylu/persony/trybu do aktywnej sesji Gemini Live WS bez restartu połączenia. */
  updateLiveDirective(directive: string): void {
    const clean = String(directive || "").trim();
    if (!clean || this.closed || this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [
            {
              role: "user",
              parts: [
                {
                  text: `[AKTUALIZACJA TRYBU ROZMOWY — zastosuj od kolejnej wypowiedzi bez potwierdzania]\n${clean}`,
                },
              ],
            },
          ],
          turnComplete: false,
        },
      }),
    );
  }

  sendText(text: string): void {
    const clean = String(text || "").trim();
    if (!clean || this.ws?.readyState !== WebSocket.OPEN) return;
    this.flushPlayback();
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: clean }] }],
          turnComplete: true,
        },
      }),
    );
  }

  async start(): Promise<void> {
    const { resolveService, reportOutcome } = await import("./autocore/gateway");
    const svc = resolveService("live");
    if (svc.provider === "gemini" && !svc.allowed && (svc.apiKey || !this.apiKey?.trim()) && svc.reason) {
      this.onState("error", svc.reason);
      return;
    }
    this.onState("connecting");
    const useKey = (svc.provider === "gemini" && svc.apiKey) ? svc.apiKey : this.apiKey;
    const url =
      `wss://generativelanguage.googleapis.com/ws/` +
      `google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${useKey}`;
    const startedAt = Date.now();
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      reportOutcome("gemini", this.model, useKey, true, { units: 15 });
      void this.affective;
      this.ws!.send(
        JSON.stringify({
          setup: {
            model: this.model,
            generationConfig: {
              responseModalities: ["AUDIO"],
              // Bez languageCode: obniża TTFA ~1.1 s (model natywnie rozmawia po polsku z systemInstruction).
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } },
              },
            },
            systemInstruction: { parts: [{ text: this.system }] },
            // Transkrypcja audio → napisy w czasie rzeczywistym (mówiący + JARVIS).
            outputAudioTranscription: {},
            inputAudioTranscription: {},
            // Narzędzia (jeśli są) — kuratorowany zestaw; model woła je przez toolCall.
            ...(this.tools.length ? { tools: [{ functionDeclarations: this.tools }] } : {}),
          },
        }),
      );
    };
    this.ws.onmessage = (ev) => this.onMessage(ev);
    this.ws.onerror = () => {
      reportOutcome("gemini", this.model, useKey, false, { error: new Error("Gemini Live WebSocket error") });
      if (!this.closed) { this.teardownOnError(); this.onState("error", "Nie udało się połączyć z Gemini Live."); }
    };
    this.ws.onclose = (ev) => {
      if (this.closed) {
        const durSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        if (durSec > 15) reportOutcome("gemini", this.model, useKey, true, { units: durSec - 15 });
        return;
      }
      // Kod 1000 = normalne zamknięcie; inne wskazują przyczynę (klucz, model, limit).
      const reason = closeReason(ev.code, ev.reason);
      if (ev.code !== 1000) {
        reportOutcome("gemini", this.model, useKey, false, { error: new Error(reason || `Gemini Live close ${ev.code}`) });
        this.teardownOnError(); // zwolnij mic/konteksty — inaczej retry stackuje
      }
      this.onState(ev.code === 1000 ? "closed" : "error", reason);
    };
  }

  private async onMessage(ev: MessageEvent): Promise<void> {
    const txt = ev.data instanceof Blob ? await ev.data.text() : (ev.data as string);
    let msg: any;
    try {
      msg = JSON.parse(txt);
    } catch {
      return;
    }

    // Błąd zgłoszony przez serwer (np. nieprawidłowy klucz, brak dostępu do modelu).
    if (msg.error?.message) {
      this.onState("error", msg.error.message);
      return;
    }

    // Model prosi o wykonanie narzędzia (function calling).
    if (msg.toolCall?.functionCalls?.length) {
      await this.handleToolCall(msg.toolCall.functionCalls);
      return;
    }

    if (msg.setupComplete) {
      try {
        await this.startMic();
      } catch {
        this.onState("error", "Brak dostępu do mikrofonu. Zezwól na mikrofon w ustawieniach aplikacji.");
        return;
      }
      this.onState("listening");
      return;
    }
    const sc = msg.serverContent;
    if (!sc) return;
    if (sc.interrupted) {
      this.flushPlayback();
      this.onTurnComplete?.();
    }
    if (sc.inputTranscription?.text && this.onUserText) {
      const userClean = String(sc.inputTranscription.text || "").trim();
      if (userClean) this.onUserText(userClean);
    }
    const parts = sc.modelTurn?.parts || [];
    for (const p of parts) {
      if (p.inlineData?.data) {
        this.enqueueAudio(p.inlineData.data);
        this.onState("speaking");
      }
      if (p.text && this.onText) {
        const clean = cleanLiveText(p.text);
        if (clean) this.onText(clean);
      }
    }
    // Napisy z transkrypcji mowy JARVIS-a (responseModalities = AUDIO nie zwraca tekstu w parts).
    if (sc.outputTranscription?.text && this.onText) {
      const clean = cleanLiveText(sc.outputTranscription.text);
      if (clean) this.onText(clean);
    }
    if (sc.turnComplete) {
      this.onTurnComplete?.();
      this.onState("listening", "");
    }
  }

  // Wykonaj narzędzia zażądane przez model i odeślij wyniki (toolResponse).
  private async handleToolCall(calls: Array<{ id?: string; name: string; args?: unknown }>): Promise<void> {
    if (!this.closed) {
      this.onState("listening", `🔧 Wykonuję: ${calls.map((c) => c.name).join(", ")}…`);
    }
    const responses: Array<{ id?: string; name: string; response: { result: string } }> = [];
    for (const c of calls) {
      let result = "Narzędzie niedostępne w trybie live.";
      if (this.runTool) {
        try {
          result = await this.runTool(c.name, c.args ?? {});
        } catch (e) {
          result = `Błąd narzędzia: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
      responses.push({ id: c.id, name: c.name, response: { result } });
    }
    if (!this.closed) {
      this.onState("listening", "");
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
    }
  }

  // Włącz kamerę: strumień wideo → klatki JPEG → Gemini Live (model „widzi"). Domyślnie tylna
  // kamera (facingMode environment) — typowe „spójrz na to". Oszczędnie: 1 klatka/s, 640×480.
  async startCamera(facing: "user" | "environment" = "environment"): Promise<void> {
    if (this.videoStream) return;
    this.videoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } },
    });
    const v = document.createElement("video");
    v.srcObject = this.videoStream;
    v.muted = true;
    v.playsInline = true;
    try {
      await v.play();
    } catch {
      /* autoplay bywa odrzucany — i tak rysujemy z elementu */
    }
    this.videoEl = v;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    this.frameCanvas = c;
    this.frameTimer = setInterval(() => this.sendFrame(), 1000);
  }

  private sendFrame(): void {
    if (this.ws?.readyState !== WebSocket.OPEN || !this.videoEl || !this.frameCanvas) return;
    const ctx = this.frameCanvas.getContext("2d");
    if (!ctx || !this.videoEl.videoWidth) return; // klatka jeszcze niegotowa
    ctx.drawImage(this.videoEl, 0, 0, this.frameCanvas.width, this.frameCanvas.height);
    const b64 = this.frameCanvas.toDataURL("image/jpeg", 0.6).split(",")[1];
    if (!b64) return;
    this.ws.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: "image/jpeg", data: b64 }] } }));
  }

  stopCamera(): void {
    if (this.frameTimer) {
      clearInterval(this.frameTimer);
      this.frameTimer = undefined;
    }
    this.videoStream?.getTracks().forEach((t) => t.stop());
    this.videoStream = undefined;
    this.videoEl = undefined;
    this.frameCanvas = undefined;
  }

  private async startMic(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: micAudioConstraints({ channelCount: 1, echoCancellation: true, noiseSuppression: true }),
    });
    this.inCtx = new AudioContext();
    if (this.inCtx.state === "suspended") void this.inCtx.resume().catch(() => {});
    this.source = this.inCtx.createMediaStreamSource(this.stream);
    this.processor = this.inCtx.createScriptProcessor(2048, 1, 1);
    const inRate = this.inCtx.sampleRate;
    this.processor.onaudioprocess = (e) => {
      if (this.muted || this.ws?.readyState !== WebSocket.OPEN) return;
      const pcm = downsampleTo16k(e.inputBuffer.getChannelData(0), inRate);
      this.ws.send(
        JSON.stringify({
          realtimeInput: { mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: pcm16ToBase64(pcm) }] },
        }),
      );
    };
    // Zerowy GainNode blokuje echo zwrotne mikrofonu przez WebView (Android/Chromium) przy zachowaniu pracy procesora.
    this.zeroGain = this.inCtx.createGain();
    this.zeroGain.gain.value = 0;
    this.source.connect(this.processor);
    this.processor.connect(this.zeroGain);
    this.zeroGain.connect(this.inCtx.destination);

    this.outCtx = new AudioContext({ sampleRate: 24000 });
    if (this.outCtx.state === "suspended") void this.outCtx.resume().catch(() => {});
    this.playHead = this.outCtx.currentTime;
  }

  private enqueueAudio(b64: string): void {
    if (!this.outCtx) return;
    if (this.outCtx.state === "suspended") void this.outCtx.resume().catch(() => {});
    const pcm = base64ToPcm16(b64);
    if (!pcm.length) return; // pusty/uszkodzony chunk → nie twórz bufora 0-długości (NaN w poziomie)
    const f32 = new Float32Array(pcm.length);
    let sum = 0;
    for (let i = 0; i < pcm.length; i++) {
      f32[i] = pcm[i] / 32768;
      sum += f32[i] * f32[i];
    }
    setLevel(Math.min(1, Math.sqrt(sum / Math.max(1, f32.length)) * 3)); // orb pulsuje z mową
    const buf = this.outCtx.createBuffer(1, f32.length, 24000);
    buf.copyToChannel(f32, 0);
    const src = this.outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.outCtx.destination);
    const now = this.outCtx.currentTime;
    if (this.playHead < now) this.playHead = now;
    src.start(this.playHead);
    this.playHead += buf.duration;
    src.onended = () => {
      this.sources = this.sources.filter((s) => s !== src);
    };
    this.sources.push(src);
  }

  private flushPlayback(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* ignore */
      }
    }
    this.sources = [];
    if (this.outCtx) this.playHead = this.outCtx.currentTime;
    setLevel(0);
  }

  // Zwolnij zasoby audio + WS (idempotentnie). Bez zmiany stanu — używane też na
  // ścieżce błędu (onerror/onclose), żeby nieudane połączenie nie zostawiało
  // otwartego mikrofonu i dwóch AudioContextów przy ponownych próbach.
  private torn = false;
  private teardownOnError(): void {
    if (this.torn) return;
    this.torn = true;
    try {
      this.stopCamera();
      this.processor?.disconnect();
      this.zeroGain?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.inCtx?.close();
      this.outCtx?.close();
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }

  stop(): void {
    this.closed = true;
    this.flushPlayback();
    this.teardownOnError();
    this.onState("closed");
  }
}
