import { useEffect, useRef, useState } from "react";
import { LiveSession, liveToolDeclarations, LIVE_VOICE_STYLE, LIVE_MODEL_NATIVE, LIVE_MODEL_STABLE, type LiveState } from "../lib/liveVoice";
import { toolDefs, runTool } from "../lib/tools";
import { riskOf } from "../lib/permissions";
import { ConversationLoop, type LoopState } from "../lib/voiceLoop";
import { systemPrompt, resolveProvider, hasUsableBrain } from "../lib/brain";
import { PROVIDERS } from "../lib/providers/registry";
import { subscribeLevel } from "../lib/audioLevel";
import { primaryKey } from "../lib/keys";
import { memoryContextBlock, resolveNamespace } from "../lib/memoryService";
import {
  COLAB_NOTEBOOK_URL,
  JarvisLiveClient,
  probeJarvisLiveHealth,
  type LiveConfirmationTicket,
  type LiveConnState,
  type LiveDiagnostics,
  type LiveMemoryItem,
  type LiveMode,
  type LivePersona,
  type LiveTranscriptItem,
} from "../lib/jarvisLiveClient";
import {
  checkActiveColabHealth,
  connectColabFromClipboard,
  describeActiveBrain,
  getColabStatus,
  isActiveBrainColab,
  shortModelLabel,
  subscribeColabStatus,
  type ColabRuntimeStatus,
} from "../lib/colabConnect";
import {
  buildLiveConversationPrompt,
  LIVE_CONVERSATION_SPARKS,
  LIVE_PERSONA_LIST,
} from "../lib/liveConversationIntelligence";
import {
  applyQuickModelChoice,
  fetchColabModelCatalog,
  listReadyQuickModels,
  switchColabModelLive,
  type ColabCatalogItem,
} from "../lib/modelHub";
import { getColabUsageSummary, subscribeColabTelemetry } from "../lib/colabTelemetry";
import { store } from "../lib/store";
import { brand } from "../lib/brand";
import { toast } from "../lib/toast";
import { acquireVoice, releaseVoice } from "../lib/voiceSession";
import { runAutonomousZeroFrictionSetup } from "../lib/autoSetup";
import { ensureMicPermission } from "../lib/mic";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import type { Msg } from "../lib/providers/types";

type Engine = "jarvis-live" | "gemini" | "loop";
type AnyState = LiveState | LoopState | LiveConnState;

const LABEL: Record<string, string> = {
  disconnected: "Rozłączono",
  connecting: "Łączę…",
  reconnecting: "Ponawiam połączenie…",
  listening: "Słucham…",
  thinking: "Myślę…",
  speaking: "Mówię…",
  barge_in: "Przerwano — słucham…",
  closed: "Zakończono",
  error: "Błąd połączenia",
};

const MODES: LiveMode[] = ["auto", "fast", "smart", "deep"];

function pickInitialEngine(geminiKey: string): Engine {
  // Jeśli użytkownik ma podłączony Google Colab GPU lub świadomie przypięty inny dostawca (nie Gemini),
  // rozmowa na żywo startuje od razu na jego aktywnym mózgu (`loop`) zamiast wymuszać Gemini Live.
  if (isActiveBrainColab(store.settings)) return "loop";
  const pinned = store.settings.provider;
  if (pinned && pinned !== "auto" && pinned !== "gemini") return "loop";
  return geminiKey ? "gemini" : "loop";
}

export default function LiveOverlay({
  onClose,
  recentMessages,
}: {
  onClose: () => void;
  recentMessages?: { role: "user" | "assistant"; text: string }[];
}) {
  const geminiKey = primaryKey("gemini");
  const liveVoiceUrl = store.settings.liveVoiceUrl || "http://127.0.0.1:3230";

  const [engine, setEngine] = useState<Engine>(() => pickInitialEngine(geminiKey));
  const [liveServerAvailable, setLiveServerAvailable] = useState(false);
  const [state, setState] = useState<AnyState>("connecting");
  const [detail, setDetail] = useState("");
  const [caption, setCaption] = useState("");
  const [camOn, setCamOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [bargePulse, setBargePulse] = useState(false);
  const [liveMode, setLiveMode] = useState<LiveMode>(store.settings.liveVoiceMode || "auto");
  const [persona, setPersona] = useState<LivePersona>(store.settings.liveVoicePersona || "natural");
  const [transcript, setTranscript] = useState<LiveTranscriptItem[]>([]);
  const [diagnostics, setDiagnostics] = useState<LiveDiagnostics | null>(null);
  const [loopMetrics, setLoopMetrics] = useState<{
    model?: string;
    via?: string;
    ttftMs?: number;
    totalMs?: number;
    fellBack?: boolean;
  } | null>(null);
  const [colabStatus, setColabStatus] = useState<ColabRuntimeStatus>(() => getColabStatus());
  const [colabBalanceCu, setColabBalanceCu] = useState<number>(() => getColabUsageSummary(store.settings.modalUrl).remainingPoolCu);
  const [colabActionBusy, setColabActionBusy] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [colabModels, setColabModels] = useState<ColabCatalogItem[]>([]);
  const [modelSwitchBusy, setModelSwitchBusy] = useState("");
  const [confirmation, setConfirmation] = useState<LiveConfirmationTicket | null>(null);
  const [showMemory, setShowMemory] = useState(false);
  const [memories, setMemories] = useState<LiveMemoryItem[]>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState("");
  const [hybridInput, setHybridInput] = useState("");

  const liveClientRef = useRef<JarvisLiveClient | null>(null);
  const liveRef = useRef<LiveSession | null>(null);
  const loopRef = useRef<ConversationLoop | null>(null);
  const pendingConfirm = useRef<{ sig: string; at: number } | null>(null);
  const reachedLive = useRef(false);
  const nativeFailed = useRef(false);
  const coreRef = useRef<HTMLDivElement>(null);
  const transcriptBoxRef = useRef<HTMLDivElement>(null);
  const genRef = useRef(0);
  const bargeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const personaRef = useRef<LivePersona>(persona);
  const modeRef = useRef<LiveMode>(liveMode);
  personaRef.current = persona;
  modeRef.current = liveMode;

  useEffect(() => {
    const refreshBal = () => setColabBalanceCu(getColabUsageSummary(getColabStatus().endpoint || store.settings.modalUrl).remainingPoolCu);
    const off = subscribeColabStatus((st) => {
      setColabStatus(st);
      refreshBal();
    });
    const offTel = subscribeColabTelemetry(refreshBal);
    if (isActiveBrainColab(store.settings)) {
      void checkActiveColabHealth(5000, { silent: true });
    }
    const iv = setInterval(() => {
      if (isActiveBrainColab(store.settings) && document.visibilityState === "visible") {
        void checkActiveColabHealth(4500, { silent: true });
      }
    }, 15_000);
    return () => {
      off();
      offTel();
      clearInterval(iv);
    };
  }, []);

  useEffect(() => {
    const box = transcriptBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [transcript]);

  useEffect(() => {
    return subscribeLevel((v) => {
      const el = coreRef.current;
      if (el) {
        el.style.transform = `scale(${(1 + v * 0.5).toFixed(3)})`;
        el.style.filter = `brightness(${(1 + v * 0.8).toFixed(2)})`;
      }
    });
  }, []);

  const flashBargeIn = () => {
    setBargePulse(true);
    if (bargeTimerRef.current) clearTimeout(bargeTimerRef.current);
    bargeTimerRef.current = setTimeout(() => setBargePulse(false), 1100);
  };

  const toggleCamera = async () => {
    const s = liveRef.current;
    if (!s) return;
    if (camOn) {
      s.stopCamera();
      setCamOn(false);
    } else {
      try {
        await s.startCamera();
        setCamOn(true);
      } catch {
        setDetail("Brak dostępu do kamery. Zezwól na kamerę w ustawieniach aplikacji.");
      }
    }
  };

  const stopAll = () => {
    genRef.current++;
    setCamOn(false);
    setConfirmation(null);
    liveClientRef.current?.disconnect();
    liveClientRef.current = null;
    liveRef.current?.stop();
    liveRef.current = null;
    loopRef.current?.stop();
    loopRef.current = null;
  };

  const refreshMemories = async (query = memoryQuery) => {
    const cli = liveClientRef.current;
    if (!cli) return;
    const list = await cli.listMemories(query).catch(() => []);
    setMemories(list);
  };

  const currentLoopPrompt = (p: LivePersona = personaRef.current, m: LiveMode = modeRef.current) =>
    buildLiveConversationPrompt({
      persona: p,
      mode: m,
      compact: isActiveBrainColab(store.settings),
    });

  const startEngine = (which: Engine) => {
    stopAll();
    const myGen = genRef.current;
    setCaption("");
    setDetail("");
    setState("connecting");

    if (which === "jarvis-live") {
      const cli = new JarvisLiveClient(
        {
          onState: (s, d) => {
            if (genRef.current !== myGen) return;
            setState(s);
            if (d !== undefined) setDetail(d);
            if (s === "barge_in") flashBargeIn();
          },
          onTranscript: (items) => {
            if (genRef.current !== myGen) return;
            setTranscript(items);
            const last = items[items.length - 1];
            if (last) setCaption(last.text.slice(-300));
          },
          onDiagnostics: (diag) => {
            if (genRef.current !== myGen) return;
            setDiagnostics(diag);
          },
          onConfirmation: (ticket) => {
            if (genRef.current !== myGen) return;
            setConfirmation(ticket);
          },
          onMemorySaved: (saved) => {
            if (genRef.current !== myGen) return;
            if (saved.length) toast(`🧠 Zapamiętano: ${saved[0].content.slice(0, 72)}`);
          },
          onBargeIn: () => {
            if (genRef.current !== myGen) return;
            flashBargeIn();
          },
        },
        {
          baseUrl: liveVoiceUrl,
          token: store.settings.liveVoiceToken || "",
          mode: modeRef.current,
          persona: personaRef.current,
        },
      );
      liveClientRef.current = cli;
      cli.setMuted(muted);
      void cli.connect().catch((err) => {
        if (genRef.current !== myGen) return;
        setState("error");
        setDetail(err instanceof Error ? err.message : "Nie udało się połączyć z JARVIS Live (:3230).");
      });
      return;
    }

    if (which === "gemini") {
      if (!geminiKey) {
        setState("error");
        setDetail("Tryb Gemini Live wymaga klucza Gemini. Możesz użyć trybu rozmowy (Colab GPU / dowolny model) poniżej.");
        return;
      }
      void (async () => {
        let mem0Block = "";
        try {
          const ns = resolveNamespace(store.settings.activeProjectId);
          mem0Block = await memoryContextBlock("Rozmowa głosowa na żywo z użytkownikiem.", ns);
        } catch {
          /* brak pamięci → czysty prompt */
        }
        if (genRef.current !== myGen) return;
        const liveTools = liveToolDeclarations(toolDefs, riskOf, true);
        const liveRunTool = async (name: string, args: unknown) => {
          const outbound = !name.startsWith("mcp_") && riskOf(name) === "outbound";
          if (outbound) {
            const sig = `${name}:${JSON.stringify(args ?? {})}`;
            const now = Date.now();
            const prev = pendingConfirm.current;
            if (!prev || prev.sig !== sig || now - prev.at > 60_000) {
              pendingConfirm.current = { sig, at: now };
              return "WYMAGA POTWIERDZENIA GŁOSOWEGO: nic jeszcze nie zrobiono. Zapytaj użytkownika na głos, czy mam to wykonać, i wywołaj to samo narzędzie PONOWNIE dopiero po wyraźnym „tak”.";
            }
            pendingConfirm.current = null;
          }
          return runTool(name, args);
        };
        const useNative = !nativeFailed.current;
        reachedLive.current = false;
        const session = new LiveSession(
          geminiKey,
          `${systemPrompt({ mem0Block })}\n\n${LIVE_VOICE_STYLE}\n\n${currentLoopPrompt()}`,
          (s, d) => {
            if (genRef.current !== myGen) return;
            if (s === "listening") reachedLive.current = true;
            if (s === "error" && useNative && !reachedLive.current && !nativeFailed.current) {
              nativeFailed.current = true;
              toast("🔄 Głos natywny niedostępny — przełączam na stabilny tryb Gemini Live.");
              startEngine("gemini");
              return;
            }
            setState(s);
            if (d) setDetail(d);
          },
          (t) => setCaption((c) => (c + t).slice(-300)),
          liveTools,
          liveRunTool,
          store.settings.geminiVoice?.trim() || "Charon",
          useNative ? LIVE_MODEL_NATIVE : LIVE_MODEL_STABLE,
          useNative,
        );
        liveRef.current = session;
        session.start().catch(() => {
          if (genRef.current === myGen) setState("error");
        });
      })();
      return;
    }

    if (!hasUsableBrain()) {
      setState("error");
      setDetail("Brak aktywnego mózgu AI. Kliknij „⚡ Połącz Colab ze schowka” poniżej albo dodaj klucz w ⚙ Ustawienia.");
      return;
    }

    const loop = new ConversationLoop(
      (s, d) => {
        if (genRef.current !== myGen) return;
        setState(s);
        if (d !== undefined) setDetail(d);
      },
      (t) => {
        if (genRef.current !== myGen) return;
        setCaption(t);
      },
      undefined,
      currentLoopPrompt(),
      undefined,
      {
        progressiveTts: true,
        maxSpokenSentences: 6,
        maxSpokenChars: 760,
        onStatus: (statusMsg) => {
          if (genRef.current !== myGen) return;
          setDetail(statusMsg || "");
        },
        onTurn: (turn) => {
          if (genRef.current !== myGen) return;
          setTranscript((prev) => {
            const idx = prev.findIndex((item) => item.id === turn.id);
            const nextItem: LiveTranscriptItem = {
              id: turn.id,
              role: turn.role,
              text: turn.text,
              interrupted: turn.interrupted,
              model: turn.model ? shortModelLabel(turn.model) : undefined,
              mode: modeRef.current.toUpperCase(),
              at: Date.now(),
            };
            if (idx >= 0) {
              const copy = prev.slice();
              copy[idx] = nextItem;
              return copy;
            }
            return [...prev.slice(-39), nextItem];
          });
        },
        onMetrics: (m) => {
          if (genRef.current !== myGen) return;
          setLoopMetrics({
            model: m.model,
            via: m.via,
            ttftMs: m.ttftMs,
            totalMs: m.totalMs,
            fellBack: m.fellBack,
          });
        },
      },
    );
    // Przekaż ostatnie tury z czatu dla ciągłości kontekstu (pamięć rozmowy!)
    if (Array.isArray(recentMessages) && recentMessages.length > 0) {
      const seed: Msg[] = recentMessages
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.text.trim())
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.text.trim() }));
      if (seed.length > 0) loop.seedHistory(seed);
    }
    loopRef.current = loop;
    loop.setMuted(muted);
    loop.start();
  };

  useEffect(() => {
    let cancelled = false;
    startEngine(engine);
    // Cicha sonda lokalnej usługi JARVIS Live (:3230) — jeśli działa, automatycznie przełącz na Full-Duplex WS
    void probeJarvisLiveHealth(liveVoiceUrl, 750, store.settings.liveVoiceToken || "").then((res) => {
      if (cancelled || !res.ok) return;
      setLiveServerAvailable(true);
      setEngine("jarvis-live");
      startEngine("jarvis-live");
    });
    return () => {
      cancelled = true;
      if (bargeTimerRef.current) clearTimeout(bargeTimerRef.current);
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchEngine = (which: Engine) => {
    setEngine(which);
    startEngine(which);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    liveClientRef.current?.setMuted(next);
    loopRef.current?.setMuted(next);
  };

  const handlePrimaryVoiceButton = () => {
    if (engine === "jarvis-live") {
      if (state === "speaking" || state === "thinking") {
        liveClientRef.current?.sendBargeIn();
        flashBargeIn();
        return;
      }
      if (state === "error" || state === "closed" || state === "disconnected") {
        startEngine("jarvis-live");
        return;
      }
      toggleMute();
      return;
    }
    if (engine === "loop") {
      if (state === "speaking" || state === "thinking") {
        loopRef.current?.interrupt();
        flashBargeIn();
        return;
      }
      if (state === "error" || state === "closed") {
        startEngine("loop");
        return;
      }
      toggleMute();
      return;
    }
    if (state === "error" || state === "closed") {
      startEngine(engine);
    } else {
      toggleMute();
    }
  };

  const handleModeChange = (m: LiveMode) => {
    setLiveMode(m);
    modeRef.current = m;
    store.setSettings({ liveVoiceMode: m });
    liveClientRef.current?.setMode(m);
    loopRef.current?.setSystemSuffix(currentLoopPrompt(personaRef.current, m));
  };

  const handlePersonaChange = (p: LivePersona) => {
    setPersona(p);
    personaRef.current = p;
    store.setSettings({ liveVoicePersona: p });
    liveClientRef.current?.setPersona(p);
    loopRef.current?.setSystemSuffix(currentLoopPrompt(p, modeRef.current));
    const meta = LIVE_PERSONA_LIST.find((x) => x.id === p);
    if (meta) toast(`${meta.badge} Tryb rozmowy: ${meta.label}`);
  };

  const handleQuickConnectColab = async () => {
    if (colabActionBusy) return;
    setColabActionBusy(true);
    try {
      const res = await connectColabFromClipboard();
      if (res.ok) {
        toast(`🚀 ${res.message}`);
        if (engine !== "loop" && engine !== "jarvis-live") {
          setEngine("loop");
          startEngine("loop");
        } else if (engine === "loop") {
          startEngine("loop");
        }
      } else {
        toast(`⚠ ${res.message}`);
      }
    } finally {
      setColabActionBusy(false);
    }
  };

  const handleQuickSend = (text: string) => {
    const txt = text.trim();
    if (!txt) return;
    if (engine === "jarvis-live" && liveClientRef.current) {
      liveClientRef.current.sendTextTurn(txt);
    } else if (engine === "loop" && loopRef.current) {
      loopRef.current.say(txt);
    } else if (engine === "gemini") {
      // W Gemini Live przełącz na tryb `loop`, aby obsłużyć tekstową iskrę rozmowy
      setEngine("loop");
      startEngine("loop");
      setTimeout(() => loopRef.current?.say(txt), 120);
    }
  };

  const handleHybridSend = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = hybridInput.trim();
    if (!txt) return;
    setHybridInput("");
    handleQuickSend(txt);
  };

  const close = () => {
    stopAll();
    releaseVoice("live");
    onClose();
  };

  useEscape(close);
  const dialogTrap = useModalFocusTrap();

  useEffect(() => {
    acquireVoice("live", stopAll);
    return () => releaseVoice("live");
  }, []);

  const orbClass = bargePulse
    ? "barge"
    : state === "speaking"
      ? "speaking"
      : state === "listening"
        ? "listening"
        : "thinking";
  const failed = state === "error" || state === "closed";

  const onlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
  const activeBrain = describeActiveBrain(onlineNow, colabStatus);
  const providerLabel = (() => {
    if (activeBrain.isColab) return activeBrain.providerBadge.toUpperCase();
    const r = resolveProvider();
    if (r) return PROVIDERS[r.provider].label.toUpperCase();
    if (store.settings.ollamaUrl?.trim()) return "OLLAMA (LOKALNY)";
    if (store.settings.webllmEnabled) return "WEBLLM (ON-DEVICE)";
    return "MODEL AI";
  })();

  const displayedModel =
    engine === "jarvis-live"
      ? shortModelLabel(diagnostics?.model)
      : engine === "gemini"
        ? "Gemini Live"
        : shortModelLabel(loopMetrics?.model || activeBrain.modelFull);

  const displayedLatency =
    engine === "jarvis-live"
      ? diagnostics?.totalFirstAudioMs
        ? `${diagnostics.totalFirstAudioMs} ms`
        : diagnostics?.ttftMs
          ? `TTFT ${diagnostics.ttftMs} ms`
          : "— ms"
      : loopMetrics?.ttftMs
        ? `TTFT ${loopMetrics.ttftMs} ms`
        : colabStatus.latencyMs && activeBrain.isColab
          ? `ping ${colabStatus.latencyMs} ms`
          : "— ms";

  const displayedHardware =
    engine === "jarvis-live"
      ? diagnostics?.gpuUtilPct != null
        ? `${diagnostics.gpuName} ${diagnostics.gpuUtilPct}%`
        : diagnostics?.gpuName || "CPU"
      : activeBrain.isColab
        ? colabStatus.gpu
          ? `${colabStatus.gpu}${colabStatus.vramGb ? ` · ${colabStatus.vramGb} GB` : ""}`
          : "Colab GPU"
        : engine === "gemini"
          ? "Chmura Google"
          : "Chmura / Lokalny";

  const localMemoriesCount = (store.data.memory?.length || 0) + (store.data.journal?.length || 0);
  const displayedMemories = engine === "jarvis-live" ? (diagnostics?.memoriesCount ?? 0) : localMemoriesCount;

  const connLabel =
    engine === "jarvis-live"
      ? diagnostics?.connection === "reconnecting"
        ? "Ponowne łączenie…"
        : failed
          ? "Rozłączono"
          : "Full-Duplex WS"
      : engine === "gemini"
        ? "Gemini Live WS"
        : activeBrain.isColab
          ? colabStatus.state === "offline"
            ? "Colab rozłączony"
            : colabStatus.state === "checking"
              ? "Sprawdzam Colab…"
              : "Colab GPU Live"
          : "Strumieniowy Głos";

  const connOk = !failed && !(engine === "loop" && activeBrain.isColab && colabStatus.state === "offline");
  const sparks = LIVE_CONVERSATION_SPARKS[persona] || LIVE_CONVERSATION_SPARKS.natural;
  const activePersonaMeta = LIVE_PERSONA_LIST.find((p) => p.id === persona) || LIVE_PERSONA_LIST[0];

  return (
    <div className="sheet live" onClick={(e) => e.stopPropagation()}>
      <div
        {...dialogTrap}
        className="live-inner live-studio"
        role="dialog"
        aria-modal="true"
        aria-label="Rozmowa na żywo"
      >
        <div className="brand" style={{ textAlign: "center" }}>
          {brand()}
          <small style={{ justifyContent: "center" }}>
            <span className={`brand-dot ${connOk ? "" : "off"}`} />
            ROZMOWA NA ŻYWO ·{" "}
            {engine === "jarvis-live"
              ? `JARVIS LIVE (${(diagnostics?.mode || liveMode).toUpperCase()})`
              : engine === "gemini"
                ? "GEMINI LIVE"
                : activeBrain.isColab
                  ? activeBrain.shortText.toUpperCase()
                  : providerLabel}
          </small>
          <div className="muted" style={{ fontSize: 11 }}>
            {activePersonaMeta.badge} {activePersonaMeta.label} · {activePersonaMeta.tagline}
          </div>
        </div>

        {/* Pasek diagnostyczny na żywo: styl rozmowy + tryb głębokości + realna telemetria */}
        <div className="live-diag-bar" aria-label="Diagnostyka i tryb rozmowy na żywo">
          <div className="live-persona-pills" role="group" aria-label="Styl rozmowy na żywo">
            {LIVE_PERSONA_LIST.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`live-pill persona ${persona === p.id ? "active" : ""}`}
                onClick={() => handlePersonaChange(p.id)}
                title={p.tagline}
              >
                {p.badge} {p.label}
              </button>
            ))}
          </div>
          <div className="live-mode-pills" role="group" aria-label="Głębokość odpowiedzi">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                className={`live-pill ${liveMode === m ? "active" : ""}`}
                onClick={() => handleModeChange(m)}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="live-metrics-row">
            <span className={`live-badge ${connOk ? "ok" : "warn"}`}>● {connLabel}</span>
            <button
              type="button"
              className="live-badge clickable"
              title="Kliknij, aby przełączyć model na żywo (Colab GPU / chmura / lokalny)"
              onClick={() => {
                const next = !showModelPicker;
                setShowModelPicker(next);
                if (next && activeBrain.isColab) {
                  void fetchColabModelCatalog(4500).then(setColabModels);
                }
              }}
            >
              🧠 {modelSwitchBusy ? `⏳ ${modelSwitchBusy}…` : displayedModel}
              {(diagnostics?.fellBack || loopMetrics?.fellBack) ? " (zapas)" : ""} ▾
            </button>
            <span className="live-badge" title="Zmierzone opóźnienie do pierwszego słowa">
              ⏱ {displayedLatency}
            </span>
            <span className="live-badge" title="Sprzęt / GPU">
              🖥 {displayedHardware}
              {activeBrain.isColab && colabStatus.tokensPerSec ? ` · ${colabStatus.tokensPerSec} tok/s` : ""}
            </span>
            {activeBrain.uncensored && (
              <span className="live-badge" title="Aktywny model bez cenzury">
                🔓 Bez cenzury
              </span>
            )}
            {activeBrain.isColab && (
              <span className="live-badge" title="Bieżące saldo Compute Units Google Colab (odświeżane na żywo)">
                ⚡ Saldo {colabBalanceCu} CU{colabStatus.cuSpent != null ? ` (sesja ${colabStatus.cuSpent})` : ""}
              </span>
            )}
            <span className="live-badge" title="Pamięć o Tobie (fakty i kontekst)">
              💾 {displayedMemories} faktów
            </span>
          </div>

          {showModelPicker && (
            <div className="live-model-drawer" role="region" aria-label="Szybki wybór modelu w rozmowie na żywo">
              {activeBrain.isColab && colabStatus.state === "online" && (
                <>
                  <div className="brain-section-label">🚀 Przełącz model na żywo na Google Colab GPU</div>
                  <div className="brain-model-chips">
                    {(colabModels.length ? colabModels : []).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`brain-model-chip ${m.active ? "active" : ""}`}
                        disabled={!m.fits || Boolean(modelSwitchBusy)}
                        title={`${m.tagline} (~${m.estVramGb} GB VRAM)${m.fits ? "" : " — wymaga mocniejszego GPU"}`}
                        onClick={async () => {
                          if (m.active || !m.fits) return;
                          setModelSwitchBusy(m.label);
                          toast(`⏳ Przełączam Colab GPU na ${m.label} (~30 s)…`);
                          const res = await switchColabModelLive(m.id);
                          setModelSwitchBusy("");
                          toast(res.message);
                          if (res.ok) {
                            setShowModelPicker(false);
                            void fetchColabModelCatalog(4500).then(setColabModels);
                          }
                        }}
                      >
                        {m.badge} {m.label}{m.uncensored ? " 🔓" : ""}{m.fits ? "" : " 🔒"}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="brain-section-label">✨ Twoje gotowe mózgi (1 klik)</div>
              <div className="brain-model-chips">
                {listReadyQuickModels().map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    className={`brain-model-chip ${q.active ? "active" : ""}`}
                    onClick={() => {
                      toast(applyQuickModelChoice(q));
                      setShowModelPicker(false);
                      if (engine !== "loop" && engine !== "jarvis-live") {
                        setEngine("loop");
                        startEngine("loop");
                      }
                    }}
                  >
                    {q.badge} {q.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Pulsujący orb stanu: nasłuch / przetwarzanie / mówienie / reakcja na barge-in */}
        <div className="orb-wrap live-orb-wrap" style={{ transform: "scale(1.38)", margin: "18px 0" }}>
          <div className={`orb ${orbClass}`}>
            <div className="ring r1" />
            <div className="ring r2" />
            <div className="ring r3" />
            <div className="core" ref={coreRef} />
          </div>
        </div>

        <div className="orb-status" style={{ fontSize: 15, fontWeight: 600 }} aria-live="polite">
          {muted ? "🔇 Mikrofon wyciszony" : LABEL[state] || state}
        </div>

        {detail && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, maxWidth: 460, margin: "6px 0 0" }}>
            <p className="muted" style={{ textAlign: "center", margin: 0, color: state === "error" ? "var(--danger, #ff6b6b)" : undefined }}>
              {detail}
            </p>
            {(() => {
              const needsStt = /rozpoznawani|whisper|stt/i.test(detail) && !store.settings.localStt;
              const needsMic = /mikrofon|uprawnieni|not-allowed|odmow/i.test(detail);
              const needsColab = /colab|trycloudflare|wygas/i.test(detail);
              const needsBrain = state === "error" || /brak.*(?:m[oó]zg|klucz|model)|nie odpowiada/i.test(detail);
              if (!needsStt && !needsMic && !needsColab && !needsBrain) return null;
              return (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                  {needsStt && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12 }}
                      onClick={() => {
                        store.setSettings({ localStt: true });
                        toast("🎙 Włączono darmowy Whisper w urządzeniu — wznawiam nasłuch…");
                        startEngine(engine);
                      }}
                    >
                      🎙 Włącz darmowy Whisper (0 zł) i wznów
                    </button>
                  )}
                  {needsMic && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12 }}
                      onClick={async () => {
                        const ok = await ensureMicPermission();
                        if (ok) {
                          toast("🎙 Mikrofon odblokowany — wznawiam…");
                          startEngine(engine);
                        } else {
                          toast("⚠ Zezwól na mikrofon w ustawieniach przeglądarki lub Androida.");
                        }
                      }}
                    >
                      🔓 Odblokuj mikrofon i wznów
                    </button>
                  )}
                  {needsColab && (
                    <button
                      type="button"
                      className="btn primary"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12 }}
                      onClick={() => void handleQuickConnectColab()}
                    >
                      🚀 Połącz Colab (1 klik)
                    </button>
                  )}
                  {needsBrain && (
                    <button
                      type="button"
                      className="btn"
                      style={{ width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12 }}
                      onClick={async () => {
                        toast("✨ Naprawiam i dobieram działający mózg…");
                        const res = await runAutonomousZeroFrictionSetup();
                        toast(res.summary);
                        startEngine(engine);
                      }}
                    >
                      ✨ Napraw automatycznie i wznów
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* Karta twardego potwierdzenia dla niebezpiecznych akcji */}
        {confirmation && (
          <div className="live-confirm-card" role="alertdialog" aria-label="Potwierdzenie akcji bezpieczeństwa">
            <div className="live-confirm-title">🛡 Wymagane potwierdzenie ({confirmation.risk.toUpperCase()})</div>
            <p className="live-confirm-body">{confirmation.summary}</p>
            <div className="live-confirm-actions">
              <button
                type="button"
                className="btn live-btn-danger"
                onClick={() => liveClientRef.current?.confirmTool(confirmation.confirmationId, true)}
              >
                ✅ Potwierdź wykonanie
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => liveClientRef.current?.confirmTool(confirmation.confirmationId, false)}
              >
                ❌ Odrzuć / Anuluj
              </button>
            </div>
          </div>
        )}

        {/* Duży przycisk rozmowy / barge-in + natychmiastowe wyciszenie (Mute) */}
        <div className="live-primary-controls">
          <button
            type="button"
            className={`btn live-big-talk ${state === "speaking" || state === "thinking" ? "interrupt" : muted ? "muted" : "active"}`}
            onClick={handlePrimaryVoiceButton}
          >
            {state === "speaking" || state === "thinking"
              ? "✋ Przerwij (Barge-In)"
              : failed
                ? "↻ Połącz ponownie"
                : muted
                  ? "🎙 Wznów nasłuch"
                  : "🎙 Rozmowa aktywna"}
          </button>
          <button
            type="button"
            className={`btn live-mute-btn ${muted ? "is-muted" : ""}`}
            onClick={toggleMute}
            aria-pressed={muted}
          >
            {muted ? "🔇 Wyciszony" : "🔇 Wycisz (Mute)"}
          </button>
        </div>

        {/* Transkrypcja na żywo (dla JARVIS Live ORAZ trybu strumieniowego loop / Colab GPU!) */}
        {(engine === "jarvis-live" || engine === "loop") && transcript.length > 0 ? (
          <div className="live-transcript" ref={transcriptBoxRef} aria-live="polite">
            {transcript.slice(-10).map((item) => (
              <div key={item.id} className={`live-msg ${item.role}`}>
                <span className="live-msg-who">
                  {item.role === "user" ? "Ty" : `JARVIS${item.model ? ` (${item.model})` : ""}`}:
                </span>{" "}
                <span>{item.text}</span>
                {item.interrupted && <em className="live-interrupted-tag"> [przerwano]</em>}
              </div>
            ))}
          </div>
        ) : (
          <>
            {caption && (
              <p className="muted" style={{ textAlign: "center", maxWidth: 440, marginTop: 10 }}>
                {caption}
              </p>
            )}
            {/* Iskry rozmowy — 1 klik na starcie, żeby zacząć naprawdę ciekawą rozmowę */}
            <div className="live-sparks" aria-label="Tematy na start rozmowy">
              {sparks.map((sp) => (
                <button
                  key={sp.label}
                  type="button"
                  className="live-spark-chip"
                  onClick={() => handleQuickSend(sp.prompt)}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Hybrydowe pole tekstowe (działa równolegle z mikrofonem) */}
        {(engine === "jarvis-live" || engine === "loop") && (
          <form className="live-hybrid-form" onSubmit={handleHybridSend}>
            <input
              type="text"
              value={hybridInput}
              onChange={(e) => setHybridInput(e.target.value)}
              placeholder="Powiedz albo wpisz cokolwiek (pomysł, pytanie, temat bez filtra, kod)…"
              aria-label="Polecenie tekstowe w trybie Live"
            />
            <button type="submit" className="btn">Wyślij</button>
          </form>
        )}

        {/* Pasek akcji pomocniczych: 1-klik Colab, silniki, kamera, pamięć */}
        <div className="live-secondary-controls">
          {(!activeBrain.isColab || colabStatus.state === "offline") && (
            <button
              type="button"
              className="btn live-colab-btn"
              disabled={colabActionBusy}
              onClick={() => void handleQuickConnectColab()}
              title="Wkleja kod jarvis-colab:// ze schowka i od razu łączy Twoje GPU w 1 klik"
            >
              {colabActionBusy ? "⏳ Łączę Colab…" : "🚀 Połącz Colab (1 klik)"}
            </button>
          )}
          {activeBrain.isColab && (
            <button
              type="button"
              className="btn"
              onClick={() => void checkActiveColabHealth(5000).then((st) => toast(st.state === "online" ? `🟢 Colab GPU działa (${st.gpu || "GPU"} · ${st.latencyMs} ms)` : `🔴 ${st.error || "Colab nie odpowiada"}`))}
            >
              🔄 Sprawdź Colab
            </button>
          )}
          {!activeBrain.isColab && (
            <a
              className="btn"
              href={COLAB_NOTEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
            >
              ↗ Otwórz Colab
            </a>
          )}
          {engine !== "jarvis-live" && (
            <button type="button" className="btn" onClick={() => switchEngine("jarvis-live")}>
              ⚡ JARVIS Live WS {liveServerAvailable ? "(aktywny)" : "(:3230)"}
            </button>
          )}
          {engine !== "loop" && (
            <button type="button" className="btn" onClick={() => switchEngine("loop")}>
              🎙 Rozmowa ({activeBrain.isColab ? "Colab GPU" : "aktywny model"})
            </button>
          )}
          {engine !== "gemini" && geminiKey && (
            <button type="button" className="btn" onClick={() => switchEngine("gemini")}>
              ⚡ Gemini Live
            </button>
          )}
          {engine === "gemini" && !failed && (
            <button type="button" className="btn" onClick={() => void toggleCamera()}>
              {camOn ? "📷 Wyłącz kamerę" : "📷 Pokaż kamerę"}
            </button>
          )}
          {engine === "jarvis-live" && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                const next = !showMemory;
                setShowMemory(next);
                if (next) void refreshMemories();
              }}
            >
              🧠 Pamięć ({diagnostics?.memoriesCount ?? memories.length})
            </button>
          )}
        </div>

        {/* Szuflada pamięci długoterminowej (podgląd, szukanie, edycja, usuwanie) */}
        {engine === "jarvis-live" && showMemory && (
          <div className="live-memory-panel" aria-label="Pamięć długoterminowa JARVIS Live">
            <div className="live-memory-head">
              <strong>Pamięć długoterminowa (SQLite)</strong>
              <input
                type="search"
                value={memoryQuery}
                onChange={(e) => {
                  setMemoryQuery(e.target.value);
                  void refreshMemories(e.target.value);
                }}
                placeholder="Szukaj we wspomnieniach…"
              />
            </div>
            {memories.length === 0 ? (
              <p className="muted" style={{ fontSize: 12, margin: "8px 0" }}>
                Brak zapisanych wspomnień. Powiedz „Zapamiętaj, że…” aby dodać ustalenie.
              </p>
            ) : (
              <ul className="live-memory-list">
                {memories.map((mem) => (
                  <li key={mem.id} className="live-memory-item">
                    <span className="live-mem-cat">{mem.category}</span>
                    {editingMemId === mem.id ? (
                      <div className="live-mem-edit">
                        <input
                          type="text"
                          value={editingMemText}
                          onChange={(e) => setEditingMemText(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn"
                          onClick={async () => {
                            await liveClientRef.current?.updateMemory(mem.id, editingMemText);
                            setEditingMemId(null);
                            void refreshMemories();
                          }}
                        >
                          Zapisz
                        </button>
                      </div>
                    ) : (
                      <span className="live-mem-text">{mem.content}</span>
                    )}
                    <div className="live-mem-btns">
                      <button
                        type="button"
                        title="Edytuj"
                        onClick={() => {
                          setEditingMemId(mem.id);
                          setEditingMemText(mem.content);
                        }}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        title="Usuń"
                        onClick={async () => {
                          await liveClientRef.current?.deleteMemory(mem.id);
                          void refreshMemories();
                        }}
                      >
                        🗑
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <button type="button" className="btn" style={{ maxWidth: 220, marginTop: 14 }} onClick={close}>
          ■ Zakończ rozmowę
        </button>
      </div>
    </div>
  );
}
