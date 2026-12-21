import { useEffect, useRef, useState } from "react";
import { ArrowUp, Image, ListChecks, Mic, Phone, Scale, Search, Square, Volume2, X } from "lucide-react";
import { anticipate, type RecallHit } from "../lib/recall";
import { shouldSuggestMultiStep } from "../lib/multiStepEngine";
import type { ConversationMode } from "../lib/conversationSession";
import { store } from "../lib/store";
import { speak } from "../lib/voice";
import { hapticTap } from "../lib/androidNative";
import { isStopCommand } from "../lib/controlCommand";

export default function Composer({
  onSend,
  onStop,
  onMic,
  onAttach,
  onAttachFile,
  onRemoveImage,
  onRecall,
  onCommandPalette,
  imagePreview,
  micOn,
  busy,
  micSupported,
  councilAvailable,
  externalDraft,
  lockedReason,
  conversationMode = "chat",
  onConversationModeChange,
  liveActive = false,
  onToggleLive,
}: {
  onSend: (text: string, opts?: { council?: boolean; research?: boolean; multiStep?: boolean }) => void;
  onStop?: () => void;
  onMic: () => void;
  onAttach: () => void;
  onAttachFile?: (file: File) => void;
  onRemoveImage: () => void;
  onRecall?: (query: string) => void;
  onCommandPalette?: () => void;
  imagePreview: string | null;
  micOn: boolean;
  busy: boolean;
  micSupported: boolean;
  councilAvailable?: boolean;
  externalDraft?: { id: number; text: string } | null;
  lockedReason?: string | null;
  conversationMode?: ConversationMode;
  onConversationModeChange?: (mode: ConversationMode) => void;
  liveActive?: boolean;
  onToggleLive?: () => void;
}) {
  const [text, setText] = useState("");
  const [council, setCouncil] = useState(false);
  const [research, setResearch] = useState(false);
  const [multiStep, setMultiStep] = useState(false);
  const suggestMultiStep = !multiStep && shouldSuggestMultiStep(text);
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState<RecallHit | null>(null); // 🧲 anticipatory recall
  const dismissed = useRef<string>(""); // id trafienia odrzuconego przez użytkownika
  const sentHistory = useRef<string[]>([]); // historia wysłanych poleceń (strzałka ↑/↓)
  const histIdx = useRef<number>(-1);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const isLocked = Boolean(lockedReason);

  // Bezpieczny import z zewnętrznego linku jarvis://run lub udostępnienia systemowego:
  // wypełnia pole tekstowe i ustawia fokus zamiast wykonywać nieznaną komendę w ciemno.
  useEffect(() => {
    if (!externalDraft?.text) return;
    setText(externalDraft.text);
    histIdx.current = -1;
    requestAnimationFrame(() => {
      const el = taRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 136) + "px";
      if (!isLocked) el.focus();
    });
  }, [externalDraft, isLocked]);

  // 🧲 Anticipatory recall: gdy to, co piszesz, mocno pokrywa się z czymś z Twojej
  // historii — pokaż cichy dymek „masz to już u siebie". Debounce, tylko gdy włączone
  // coachingowe podpowiedzi (settings.tips) i jest dokąd otworzyć (onRecall).
  useEffect(() => {
    if (!onRecall || store.settings.tips === false) { setHint(null); return; }
    const q = text.trim();
    if (q.length < 6) { setHint(null); return; }
    const id = window.setTimeout(() => {
      let h: RecallHit | null = null;
      try { h = anticipate(q); } catch { h = null; }
      setHint(h && h.id !== dismissed.current ? h : null);
    }, 450);
    return () => clearTimeout(id);
  }, [text, onRecall]);

  // Auto-wysokość: pole rośnie z treścią (do ~6 linijek), potem przewija.
  const autoGrow = () => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 136) + "px";
  };

  const submit = () => {
    if (isLocked) return;
    const t = text.trim();
    if (isStopCommand(t)) {
      hapticTap("medium");
      onStop?.();
      setText("");
      setHint(null);
      if (taRef.current) taRef.current.style.height = "auto";
      return;
    }
    if ((!t && !imagePreview) || busy) return;
    hapticTap("light");
    if (t) {
      sentHistory.current = [t, ...sentHistory.current.filter((x) => x !== t)].slice(0, 30);
      histIdx.current = -1;
    }
    onSend(t, {
      council: council && !imagePreview,
      research: research && !imagePreview,
      multiStep: multiStep && !imagePreview,
    });
    setText("");
    setResearch(false);
    setMultiStep(false);
    setHint(null);
    if (taRef.current) taRef.current.style.height = "auto";
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onAttachFile || busy || isLocked) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((it) => it.kind === "file" && it.type.startsWith("image/"));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (file) {
      e.preventDefault();
      onAttachFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!onAttachFile || busy || isLocked) return;
    const file = Array.from(e.dataTransfer?.files || []).find((f) => f.type.startsWith("image/"));
    if (file) onAttachFile(file);
  };

  return (
    <div
      className={dragging ? "composer-wrap composer-drop" : "composer-wrap"}
      style={isLocked ? { opacity: 0.58 } : undefined}
      onDragOver={(e) => {
        if (!onAttachFile || busy || isLocked) return;
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {imagePreview && (
        <div className="img-preview">
          <img src={imagePreview} alt="załącznik" />
          <button type="button" className="img-x" onClick={onRemoveImage} title="Usuń zdjęcie" aria-label="Usuń zdjęcie">
            <X size={12} strokeWidth={2.2} />
          </button>
        </div>
      )}
      {hint && onRecall && (
        <div
          className="journal-card"
          style={{ padding: "6px 10px", margin: "0 4px 6px", display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}
        >
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Masz to już u siebie: <b>{hint.title || hint.type}</b>
          </span>
          <button type="button" className="chip" onClick={() => { onRecall(text.trim()); setHint(null); }}>Pokaż</button>
          <button type="button" className="chip" onClick={() => { dismissed.current = hint.id; setHint(null); }} title="Ukryj" aria-label="Ukryj podpowiedź">
            <X size={13} strokeWidth={2} />
          </button>
        </div>
      )}
      <div className="composer-tools composer-tools-luxury">
        <button type="button" className="composer-pill" onClick={onAttach} title="Zdjęcie / aparat (możesz też wkleić Ctrl+V lub upuścić plik)" aria-label="Dodaj obraz" disabled={busy || isLocked}>
          <Image size={14} strokeWidth={1.9} /> <span className="pill-label">Obraz</span>
        </button>
        <button
          type="button"
          className={`composer-pill ${multiStep ? "on" : suggestMultiStep ? "is-suggested" : ""}`}
          onClick={() => { hapticTap("light"); setMultiStep((v) => !v); }}
          title={
            multiStep
              ? "Tryb wieloetapowy WŁĄCZONY — JARVIS ułoży plan, wykona kroki na narzędziach i sprawdzi wyniki"
              : suggestMultiStep
                ? "Wykryto złożone zadanie — kliknij, aby wykonać je wieloetapowo krok po kroku!"
                : "Wieloetapowy plan: rozbij zadanie na kroki, przekaż wyniki i zweryfikuj całość"
          }
          aria-label="Wieloetapowo"
          disabled={busy || isLocked}
          aria-pressed={multiStep}
        >
          <ListChecks size={14} strokeWidth={1.9} /> <span className="pill-label">Plan</span>
        </button>
        <button
          type="button"
          className={`composer-pill ${research ? "on" : ""}`}
          onClick={() => { hapticTap("light"); setResearch((v) => !v); }}
          title={research ? "Głębokie badanie WŁĄCZONE — JARVIS zrobi dokładny research ze źródłami" : "Głębokie badanie: dokładny research w sieci ze źródłami [1][2]"}
          aria-label="Głębokie badanie"
          disabled={busy || isLocked}
          aria-pressed={research}
        >
          <Search size={14} strokeWidth={1.9} /> <span className="pill-label">Badanie</span>
        </button>
        {councilAvailable && (
          <button
            type="button"
            className={`composer-pill ${council ? "on" : ""}`}
            onClick={() => { hapticTap("light"); setCouncil((v) => !v); }}
            title={research ? "Konsylium" : council ? "Konsylium WŁĄCZONE — to pytanie pójdzie do kilku modeli" : "Konsylium: zapytaj kilka modeli o to pytanie"}
            aria-label="Konsylium"
            disabled={busy || isLocked}
            aria-pressed={council}
          >
            <Scale size={14} strokeWidth={1.9} /> <span className="pill-label">Konsylium</span>
          </button>
        )}
        {text.trim() && !isLocked && (
          <button
            type="button"
            className="composer-pill"
            onClick={() => void speak(text, { ...store.settings, speak: true }).catch(() => {})}
            title="Przeczytaj wpisany/wklejony tekst na głos (dosłownie)"
            aria-label="Przeczytaj na głos"
          >
            <Volume2 size={14} strokeWidth={1.9} /> <span className="pill-label">Czytaj</span>
          </button>
        )}
        <div className="spacer" />
        {onConversationModeChange && (
          <div className="conv-mode-seg conv-mode-seg-luxury" role="group" aria-label="Tryb komunikacji">
            <button
              type="button"
              className={`conv-mode-btn ${conversationMode === "chat" && !liveActive ? "on" : ""}`}
              onClick={() => onConversationModeChange("chat")}
              title="Zwykły czat tekstowy"
            >
              💬 Czat
            </button>
            <button
              type="button"
              className={`conv-mode-btn ${conversationMode === "live" ? "on" : ""}`}
              onClick={() => onConversationModeChange("live")}
              title="Ciągła rozmowa głosowa Live"
            >
              🎧 Live
            </button>
            <button
              type="button"
              className={`conv-mode-btn ${conversationMode === "hybrid" ? "on" : ""}`}
              onClick={() => onConversationModeChange("hybrid")}
              title="Hybryda: mówisz głosem i jednocześnie piszesz/czytasz w czacie"
            >
              ⚡ Hybryda
            </button>
          </div>
        )}
        {onCommandPalette && (
          <button
            type="button"
            className="composer-pill composer-kbd"
            onClick={onCommandPalette}
            disabled={isLocked}
            title="Szybkie polecenia (Ctrl+K lub /)"
            aria-label="Otwórz szybkie polecenia"
          >
            ⌘K
          </button>
        )}
        <span className="composer-kbd-hint" aria-hidden="true">Enter ↵</span>
      </div>
      <div className="composer">
        <textarea
          ref={taRef}
          rows={1}
          value={text}
          disabled={isLocked}
          placeholder={
            isLocked
              ? `🔒 ${lockedReason}`
              : dragging
                ? "Upuść obraz tutaj…"
                : liveActive && conversationMode === "live"
                  ? "Napisz do JARVISA (odpowie głosem)…"
                  : liveActive && conversationMode === "hybrid"
                    ? "Napisz — odpowiedź w czacie, rozmowa głosowa trwa…"
                    : "Polecenie dla JARVISA…"
          }
          onPaste={handlePaste}
          onChange={(e) => {
            if (isLocked) return;
            setText(e.target.value);
            histIdx.current = -1;
            autoGrow();
          }}
          onKeyDown={(e) => {
            if (isLocked) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
              return;
            }
            if (e.key === "/" && !text && onCommandPalette) {
              e.preventDefault();
              onCommandPalette();
              return;
            }
            if (e.key === "ArrowUp" && (!text || histIdx.current >= 0) && sentHistory.current.length) {
              const next = Math.min(sentHistory.current.length - 1, histIdx.current + 1);
              if (next !== histIdx.current) {
                e.preventDefault();
                histIdx.current = next;
                setText(sentHistory.current[next]);
                requestAnimationFrame(autoGrow);
              }
              return;
            }
            if (e.key === "ArrowDown" && histIdx.current >= 0) {
              e.preventDefault();
              const next = histIdx.current - 1;
              histIdx.current = next;
              setText(next < 0 ? "" : sentHistory.current[next]);
              requestAnimationFrame(autoGrow);
            }
          }}
        />
        {micSupported && (
          <button
            type="button"
            className={`mic ${micOn ? "on" : ""}`}
            disabled={isLocked || liveActive}
            onClick={() => { hapticTap("medium"); onMic(); }}
            title={
              liveActive
                ? "Mikrofon jest używany przez aktywną Rozmowę Live"
                : isLocked
                  ? `Zablokowane: ${lockedReason}`
                  : micOn
                    ? "Zatrzymaj nagrywanie"
                    : "Nagraj pojedynczą wiadomość"
            }
            aria-label={micOn ? "Zatrzymaj nagrywanie" : "Nagraj wiadomość"}
          >
            {micOn ? <Square size={16} strokeWidth={2.2} /> : <Mic size={18} strokeWidth={1.9} />}
          </button>
        )}
        {onToggleLive && (
          <button
            type="button"
            className={`composer-live-btn ${liveActive ? "is-active" : ""}`}
            disabled={isLocked}
            onClick={() => { hapticTap("medium"); onToggleLive(); }}
            title={liveActive ? "Zakończ aktywną Rozmowę Live (Ctrl+Shift+L)" : "Rozpocznij pełną Rozmowę Live bezpośrednio w czacie (Ctrl+Shift+L)"}
            aria-label={liveActive ? "Zakończ Rozmowę Live" : "Rozpocznij Rozmowę Live"}
          >
            {liveActive ? (
              <>
                <span className="composer-live-dot" aria-hidden="true" />
                <span>Zakończ Live</span>
              </>
            ) : (
              <>
                <Phone size={14} strokeWidth={2.1} />
                <span>ROZMOWA LIVE</span>
              </>
            )}
          </button>
        )}
        {busy ? (
          <button type="button" className="send stop" onClick={() => { hapticTap("medium"); onStop?.(); }} title="Zatrzymaj" aria-label="Zatrzymaj generowanie">
            <Square size={15} fill="currentColor" strokeWidth={2} />
          </button>
        ) : (
          <button
            type="button"
            className="send"
            onClick={submit}
            disabled={isLocked || (!text.trim() && !imagePreview)}
            title={isLocked ? `Zablokowane: ${lockedReason}` : "Wyślij (Enter)"}
            aria-label="Wyślij"
          >
            <ArrowUp size={18} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </div>
  );
}
