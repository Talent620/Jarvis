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
  JarvisLiveClient,
  probeJarvisLiveHealth,
  type LiveConfirmationTicket,
  type LiveConnState,
  type LiveDiagnostics,
  type LiveMemoryItem,
  type LiveMode,
  type LiveTranscriptItem,
} from "../lib/jarvisLiveClient";
import { store } from "../lib/store";
import { brand } from "../lib/brand";
import { toast } from "../lib/toast";
import { acquireVoice, releaseVoice } from "../lib/voiceSession";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";

type Engine = "jarvis-live" | "gemini" | "loop";
type AnyState = LiveState | LoopState | LiveConnState;

const LABEL: Record<string, string> = {
  disconnected: "Rozłączono",
  connecting: "Łączę…",
  reconnecting: "Ponawiam połączenie…",
  listening: "Słucham…",
  thinking: "Przetwarzam…",
  speaking: "Mówię…",
  barge_in: "Przerwano — słucham…",
  closed: "Zakończono",
  error: "Błąd połączenia",
};

const MODES: LiveMode[] = ["auto", "fast", "smart", "deep"];

export default function LiveOverlay({ onClose }: { onClose: () => void }) {
  const geminiKey = primaryKey("gemini");
  const liveVoiceUrl = store.settings.liveVoiceUrl || "http://127.0.0.1:3230";

  // Zachowuje pełną wsteczną kompatybilność (Gemini Live gdy klucz, inaczej lokalny loop),
  // a gdy aktywny jest lokalny silnik JARVIS Live (:3230), płynnie przełącza na Full-Duplex WebSocket.
  const [engine, setEngine] = useState<Engine>(geminiKey ? "gemini" : "loop");
  const [liveServerAvailable, setLiveServerAvailable] = useState(false);
  const [state, setState] = useState<AnyState>("connecting");
  const [detail, setDetail] = useState("");
  const [caption, setCaption] = useState("");
  const [camOn, setCamOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [bargePulse, setBargePulse] = useState(false);
  const [liveMode, setLiveMode] = useState<LiveMode>(store.settings.liveVoiceMode || "auto");
  const [transcript, setTranscript] = useState<LiveTranscriptItem[]>([]);
  const [diagnostics, setDiagnostics] = useState<LiveDiagnostics | null>(null);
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
  const genRef = useRef(0);
  const bargeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          mode: liveMode,
          persona: store.settings.liveVoicePersona || "natural",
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
        setDetail("Tryb Gemini Live wymaga klucza Gemini. Możesz użyć trybu rozmowy (dowolny model) lub JARVIS Live poniżej.");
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
          `${systemPrompt({ mem0Block })}\n\n${LIVE_VOICE_STYLE}`,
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
      setDetail("Brak skonfigurowanego modelu AI. Dodaj klucz lub uruchom lokalną Ollamę w ⚙ Ustawienia.");
      return;
    }
    const loop = new ConversationLoop(
      (s, d) => {
        setState(s);
        if (d) setDetail(d);
      },
      (t) => setCaption(t),
    );
    loopRef.current = loop;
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
    if (state === "error" || state === "closed") {
      startEngine(engine);
    } else {
      toggleMute();
    }
  };

  const handleModeChange = (m: LiveMode) => {
    setLiveMode(m);
    store.setSettings({ liveVoiceMode: m });
    liveClientRef.current?.setMode(m);
  };

  const handleHybridSend = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = hybridInput.trim();
    if (!txt) return;
    setHybridInput("");
    if (engine === "jarvis-live" && liveClientRef.current) {
      liveClientRef.current.sendTextTurn(txt);
    } else if (loopRef.current) {
      loopRef.current.say(txt);
    }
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
  const providerLabel = (() => {
    const r = resolveProvider();
    if (r) return PROVIDERS[r.provider].label.toUpperCase();
    if (store.settings.ollamaUrl?.trim()) return "OLLAMA (LOKALNY)";
    if (store.settings.webllmEnabled) return "WEBLLM (ON-DEVICE)";
    return "MODEL AI";
  })();

  const connLabel =
    engine === "jarvis-live"
      ? diagnostics?.connection === "reconnecting"
        ? "Ponowne łączenie…"
        : failed
          ? "Rozłączono"
          : "Full-Duplex WS"
      : engine === "gemini"
        ? "Gemini Live WS"
        : "Tryb lokalny";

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
          <small>
            ROZMOWA NA ŻYWO ·{" "}
            {engine === "jarvis-live"
              ? `JARVIS LIVE (${(diagnostics?.mode || liveMode).toUpperCase()})`
              : engine === "gemini"
                ? "GEMINI LIVE"
                : providerLabel}
          </small>
          <div className="muted" style={{ fontSize: 11 }}>
            🎙{" "}
            {engine === "jarvis-live"
              ? `${diagnostics?.model || "Lokalny model"} · ${connLabel}`
              : engine === "gemini"
                ? `Gemini Live (${store.settings.geminiVoice?.trim() || "Charon"})`
                : "głos rozmowy na żywo"}
          </div>
        </div>

        {/* Pasek diagnostyczny na żywo + przełącznik FAST / SMART / DEEP */}
        <div className="live-diag-bar" aria-label="Diagnostyka na żywo">
          <div className="live-mode-pills" role="group" aria-label="Tryb modelu">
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
            <span className={`live-badge ${failed ? "warn" : "ok"}`}>● {connLabel}</span>
            <span className="live-badge" title="Aktywny model">
              🧠 {diagnostics?.model || (engine === "gemini" ? "Gemini Live" : providerLabel)}
              {diagnostics?.fellBack ? " (fallback)" : ""}
            </span>
            <span className="live-badge" title="Zmierzone opóźnienie">
              ⏱ {diagnostics?.totalFirstAudioMs ? `${diagnostics.totalFirstAudioMs} ms` : diagnostics?.ttftMs ? `TTFT ${diagnostics.ttftMs} ms` : "— ms"}
            </span>
            <span className="live-badge" title="Sprzęt / GPU">
              🖥 {diagnostics?.gpuUtilPct != null ? `${diagnostics.gpuName} ${diagnostics.gpuUtilPct}%` : diagnostics?.gpuName || "CPU"}
            </span>
            <span className="live-badge" title="Pamięć długoterminowa SQLite">
              💾 {diagnostics?.memoriesCount ?? 0} wspomnień
            </span>
          </div>
        </div>

        {/* Pulsujący orb stanu: nasłuch / przetwarzanie / mówienie / reakcja na barge-in */}
        <div className="orb-wrap live-orb-wrap" style={{ transform: "scale(1.45)", margin: "24px 0" }}>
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
          <p className="muted" style={{ textAlign: "center", maxWidth: 420, margin: "6px 0 0", color: state === "error" ? "var(--danger, #ff6b6b)" : undefined }}>
            {detail}
          </p>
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
            className={`btn live-big-talk ${state === "speaking" ? "interrupt" : muted ? "muted" : "active"}`}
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

        {/* Transkrypcja na żywo (dla JARVIS Live lub podpis dla pozostałych trybów) */}
        {engine === "jarvis-live" && transcript.length > 0 ? (
          <div className="live-transcript" aria-live="polite">
            {transcript.slice(-8).map((item) => (
              <div key={item.id} className={`live-msg ${item.role}`}>
                <span className="live-msg-who">{item.role === "user" ? "Ty" : "JARVIS"}:</span>{" "}
                <span>{item.text}</span>
                {item.interrupted && <em className="live-interrupted-tag"> [przerwano]</em>}
              </div>
            ))}
          </div>
        ) : (
          caption && (
            <p className="muted" style={{ textAlign: "center", maxWidth: 420, marginTop: 12 }}>
              {caption}
            </p>
          )
        )}

        {/* Hybrydowe pole tekstowe (przydatne w środowisku bez mikrofonu lub do wklejenia symbolu układu) */}
        {(engine === "jarvis-live" || engine === "loop") && (
          <form className="live-hybrid-form" onSubmit={handleHybridSend}>
            <input
              type="text"
              value={hybridInput}
              onChange={(e) => setHybridInput(e.target.value)}
              placeholder="Wpisz polecenie lub mów do mikrofonu (np. „sprawdź git status”, „STM32H743 I2C”)…"
              aria-label="Polecenie tekstowe w trybie Live"
            />
            <button type="submit" className="btn">Wyślij</button>
          </form>
        )}

        {/* Pasek akcji pomocniczych: silniki, kamera, pamięć długoterminowa */}
        <div className="live-secondary-controls">
          {engine !== "jarvis-live" && (
            <button type="button" className="btn" onClick={() => switchEngine("jarvis-live")}>
              ⚡ JARVIS Live WS {liveServerAvailable ? "(aktywny)" : "(:3230)"}
            </button>
          )}
          {engine !== "loop" && (
            <button type="button" className="btn" onClick={() => switchEngine("loop")}>
              🎙 Tryb rozmowy (dowolny model)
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

        <button type="button" className="btn" style={{ maxWidth: 220, marginTop: 18 }} onClick={close}>
          ■ Zakończ rozmowę
        </button>
      </div>
    </div>
  );
}
