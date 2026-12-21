import { memo, useEffect, useRef, useState } from "react";
import { Calendar, Check, Copy, FileText, Globe, Mail, Orbit, RotateCw, Volume2, Zap } from "lucide-react";
import type { ChatMessage } from "../types";
import TypeText from "./TypeText";
import MultiStepCard from "./MultiStepCard";
import InlineMicroAppWidget from "./InlineMicroAppWidget";
import { speak } from "../lib/voice";
import { store } from "../lib/store";
import { isDesktop } from "../lib/desktop";
import { isNearBottom, starterSuggestions } from "../lib/chatUx";
import { detectLang, t } from "../lib/i18n";
import { buildChiefBriefing, briefingOneLiner } from "../lib/chiefOfStaff";
import { currentStreak, currentRecap } from "../lib/habit";
import { livingPulse, nextBestAction } from "../lib/livingPulse";
import { requestScreen } from "../lib/navIntent";
import { lifeEntropy } from "../lib/lifeEntropy";
import { ideaCollider, dayNumber } from "../lib/ideaCollider";
import { formatReplyProvenance } from "../lib/providerNames";
import { buildGuardianHomeWhisper, loadLifeCompass } from "../lib/lifeCompass";
import ErrorRemedyCard from "./ErrorRemedyCard";
import ReadinessGate from "./ReadinessGate";
import type { ReadinessSnapshot } from "../lib/readinessGate";
import { runAutonomousZeroFrictionSetup } from "../lib/autoSetup";
import { connectColabFromClipboard } from "../lib/colabConnect";
import { hasColabApiCredentials, startAndConnectColabAuto } from "../lib/colabAutoLauncher";
import { toast } from "../lib/toast";

// Akcje pod odpowiedzią: odsłuchaj + kopiuj (z potwierdzeniem ✓) + regeneruj.
function MsgActions({ text, onRegenerate }: { text: string; onRegenerate?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* brak dostępu do schowka */
    }
  };
  return (
    <div className="msg-actions">
      <button type="button" onClick={() => speak(text, { ...store.settings, speak: true })} title="Odsłuchaj" aria-label="Odsłuchaj">
        <Volume2 size={13} aria-hidden="true" />
        <span>Odsłuchaj</span>
      </button>
      <button type="button" onClick={copy} title="Kopiuj do schowka" aria-label="Kopiuj">
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        <span>{copied ? "Skopiowano" : "Kopiuj"}</span>
      </button>
      {onRegenerate && (
        <button type="button" onClick={onRegenerate} title="Inna odpowiedź (regeneruj)" aria-label="Regeneruj odpowiedź">
          <RotateCw size={13} aria-hidden="true" />
          <span>Ponów</span>
        </button>
      )}
    </div>
  );
}

const CONSENSUS: Record<string, { icon: string; label: string }> = {
  full: { icon: "✅", label: "Pełna zgoda modeli" },
  partial: { icon: "≈", label: "Częściowa zgoda" },
  conflict: { icon: "⚠", label: "Modele się różnią" },
  single: { icon: "•", label: "Jeden model" },
};

// Panel Trybu Konsylium: ocena zgodności + rozwijane odpowiedzi każdego modelu.
function CouncilPanel({ council }: { council: NonNullable<ChatMessage["council"]> }) {
  const c = CONSENSUS[council.consensus] || CONSENSUS.partial;
  const isExpertCouncil = Boolean(council.note?.startsWith("Rada Ekspertów"));
  return (
    <details className="council">
      <summary>
        {isExpertCouncil
          ? `🏛 Rada Ekspertów (${council.members.length} opinie) · ${c.icon} ${c.label}`
          : `⚖ Konsylium ${council.members.length} modeli · ${c.icon} ${c.label}`}
      </summary>
      {council.note && <p className="muted" style={{ margin: "6px 0", fontSize: 13 }}>{council.note}</p>}
      {council.members.map((mem, i) => (
        <div key={i} className="council-member">
          <b>{mem.label}</b>
          <p>{mem.text}</p>
        </div>
      ))}
    </details>
  );
}

// Pojedynczy bąbel — zmemoizowany: podczas streamingu zmienia się TYLKO ostatnia wiadomość
// (nowy obiekt), reszta zachowuje referencję `m` → memo pomija ich re-render. Komparator ignoruje
// tożsamość `onRetry` (zachowanie „ponów ostatnią" jest stałe), by memo realnie działało.
const MessageBubble = memo(
  function MessageBubble({ m, isLive, isLastAssistant, onRetry, onTrimAndRetry }: {
    m: ChatMessage;
    isLive: boolean;
    isLastAssistant: boolean;
    onRetry?: () => void;
    onTrimAndRetry?: () => void;
  }) {
    const isErrorMsg = m.role === "assistant" && !!m.text && m.text.startsWith("⚠");
    const displayText = isErrorMsg ? m.text.split("\n💡 Rozwiązanie:")[0] : m.text;
    const safeCitations = (m.citations || []).filter((c) => {
      try {
        const u = new URL(String(c?.url || ""));
        return u.protocol === "https:" || u.protocol === "http:";
      } catch {
        return false;
      }
    });
    const showUserVoiceTag = m.role === "user" && m.channel === "voice";
    const hasTools = Boolean(m.tools && m.tools.length > 0);
    return (
      <div className={`bubble ${m.role}`}>
        {m.role === "assistant" && !isErrorMsg && (
          <div className="sn-msg-head">
            <div className="sn-msg-head-left">
              <span className="sn-msg-core-dot" aria-hidden="true" />
              <span className="sn-msg-author">JARVIS</span>
              <span className="sn-msg-engine">Sovereign Core</span>
            </div>
            {m.channel === "voice" && (
              <span className="sn-voice-pill">
                <span aria-hidden="true">🎙</span> Live Voice
              </span>
            )}
          </div>
        )}
        {m.image && (
          <img
            className="bubble-img"
            src={`data:${m.image.mediaType || "image/png"};base64,${m.image.data}`}
            alt="załączone zdjęcie"
          />
        )}
        {isErrorMsg ? (
          <ErrorRemedyCard
            errorText={m.text}
            onRetry={isLastAssistant ? onRetry : undefined}
            onTrimAndRetry={isLastAssistant ? onTrimAndRetry : undefined}
          />
        ) : m.role === "assistant" ? (
          <>
            {m.multiStepRun && <MultiStepCard run={m.multiStepRun} />}
            <TypeText text={displayText} animate={isLive && !m.streamed} />
          </>
        ) : (
          m.text
        )}
        {(hasTools || showUserVoiceTag) && (
          <div className="tools">
            {showUserVoiceTag && (
              <span className="tag voice-channel-tag">
                <span aria-hidden="true">🎙</span> Głos
              </span>
            )}
            {(m.tools || []).map((t) => (
              <span className="tag" key={t}>{t}</span>
            ))}
          </div>
        )}
        {m.council && m.council.members.length > 1 && <CouncilPanel council={m.council} />}
        {m.role === "assistant" && !isErrorMsg && m.text && m.text.length >= 45 && (
          <InlineMicroAppWidget text={m.text} />
        )}
        {m.role === "assistant" && m.text && !isErrorMsg && (
          <MsgActions
            text={m.text}
            onRegenerate={isLastAssistant && onRetry ? onRetry : undefined}
          />
        )}
        {/* Transparentność: dokładny dostawca, model oraz ewentualny fallback i jego powód. */}
        {m.role === "assistant" && (m.via || m.model) && (
          <div
            className="msg-via"
            style={{
              fontSize: 10.5,
              color: m.fellBack ? "var(--gold, #f59e0b)" : "var(--text-dim)",
              opacity: m.fellBack ? 0.92 : 0.75,
              marginTop: 2,
              letterSpacing: 0.2,
            }}
          >
            {formatReplyProvenance(m, store.settings.modalUrl)}
          </div>
        )}
        {safeCitations.length > 0 && (
          <div className="citations">
            <div className="cit-head">Źródła</div>
            {safeCitations.map((c, i) => (
              <a key={`${c.url}-${i}`} className="cit" href={c.url} target="_blank" rel="noopener noreferrer">
                [{i + 1}] {c.title}
              </a>
            ))}
          </div>
        )}
      </div>
    );
  },
  (a, b) => a.m === b.m && a.isLive === b.isLive && a.isLastAssistant === b.isLastAssistant,
);

export default function Conversation({
  messages,
  interim,
  liveId,
  onSuggest,
  onRetry,
  onTrimAndRetry,
  thinking,
  needsSetup,
  onOpenKeys,
  onMemory,
  onBoss,
  onVoice,
  onForge,
  onFlow,
  onSoul,
  onGalaxy,
  onWeb: _onWeb,
  onUpdate,
  updateBadge,
  tasksToday,
  readiness,
  onOpenQrPair,
  onOpenTasks,
}: {
  messages: ChatMessage[];
  interim: string;
  liveId: string | null;
  onSuggest: (text: string) => void;
  onRetry?: () => void;
  onTrimAndRetry?: () => void;
  thinking?: boolean;
  needsSetup?: boolean;
  onOpenKeys?: () => void;
  onMemory?: () => void;
  onBoss?: () => void;
  onVoice?: () => void;
  onForge?: () => void;
  onFlow?: () => void;
  onSoul?: () => void;
  onGalaxy?: () => void;
  onWeb?: () => void;
  onUpdate?: () => void;
  updateBadge?: string;
  tasksToday?: number;
  readiness?: ReadinessSnapshot;
  onOpenQrPair?: () => void;
  onOpenTasks?: () => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true); // czy użytkownik jest na dole (czytalny bez re-renderu)
  const [showJump, setShowJump] = useState(false); // przycisk „↓ nowe", gdy przewinął w górę
  // Ostatnia odpowiedź asystenta — przy niej pokażemy „Regeneruj".
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const gateLocked = readiness ? !readiness.isChatUnlocked : Boolean(needsSetup);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = isNearBottom(el);
    atBottomRef.current = near;
    setShowJump(!near);
  };
  const jumpToLatest = () => { atBottomRef.current = true; setShowJump(false); endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); };

  useEffect(() => {
    // Na pustym ekranie startowym NIE przewijaj w dół (na wąskim telefonie ucinało powitanie i kartę startową!).
    if (!messages.length && !interim) return;
    // Auto-przewijaj TYLKO, gdy użytkownik jest na dole — nie wyrywaj go z czytania historii.
    if (atBottomRef.current) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, interim, liveId, thinking]);

  const isEmpty = !messages.length && !interim;
  const renderedPulseKeyRef = useRef<string | undefined>(undefined);
  renderedPulseKeyRef.current = undefined;

  useEffect(() => {
    if (!isEmpty || !renderedPulseKeyRef.current) return;
    try { localStorage.setItem("jarvis.pulse.last", renderedPulseKeyRef.current); } catch { /* ignore */ }
  });

  if (isEmpty) {
    const lang = detectLang(store.settings.lang, typeof navigator !== "undefined" ? navigator.language : undefined);
    const suggestions = starterSuggestions(new Date(), { tasksToday, desktop: isDesktop(), lang });
    // Proaktywny one-liner + nawyk (streak/recap). Liczone DEFENSYWNIE: ekran startowy jest w rdzeniu
    // (poza ScreenBoundary), więc dowolny wyjątek tutaj wywaliłby CAŁĄ apkę — degradujemy do cichego ⌀.
    const d = store.data;
    let proactive = "", streak = 0, recap = "";
    // 🫀 Living Pulse + 🧭 Life Entropy — żywa inteligencja na ekranie startowym (nigdy identyczna).
    // Defensywnie (rdzeń poza ScreenBoundary): wyjątek nie może wywalić apki → ciche ⌀.
    let pulse: ReturnType<typeof livingPulse> = null;
    let entropy: ReturnType<typeof lifeEntropy> | null = null;
    let collision: ReturnType<typeof ideaCollider> = null;
    let action: ReturnType<typeof nextBestAction> = null;
    if (!gateLocked) {
      // ⚡ „Teraz" — jedna najlepsza czynność (pilność+wartość), anty-powtórka.
      try {
        let lastA: string | undefined;
        try { lastA = localStorage.getItem("jarvis.action.last") || undefined; } catch { /* ignore */ }
        action = nextBestAction(d, Date.now(), lastA);
      } catch { /* ignore */ }
      try { proactive = briefingOneLiner(buildChiefBriefing({ tasks: d.tasks || [], reminders: d.reminders || [], calendar: d.calendar || [], leads: d.leads || [], people: d.world?.entities || [] }, Date.now())); } catch { /* ignore */ }
      try { streak = currentStreak(); } catch { /* ignore */ }
      try { recap = currentRecap().line; } catch { /* ignore */ }
      try {
        let last: string | undefined;
        try { last = localStorage.getItem("jarvis.pulse.last") || undefined; } catch { /* ignore */ }
        pulse = livingPulse(d, Date.now(), last);
        renderedPulseKeyRef.current = pulse?.key;
      } catch { /* ignore */ }
      try { entropy = lifeEntropy(d, Date.now()); } catch { /* ignore */ }
      try { collision = ideaCollider(d, dayNumber(Date.now())); } catch { /* ignore */ }
    }
    const entColor = !entropy ? "var(--cyan)" : entropy.score < 20 ? "#39d98a" : entropy.score < 45 ? "var(--cyan)" : entropy.score < 70 ? "var(--gold)" : "#ff6b6b";
    return (
      <div className="convo">
        <div className="empty">
          <div className="slw-hero-stage">
            <div className="slw-hero-kicker">
              <span className="sn-msg-core-dot" aria-hidden="true" />
              <span>JARVIS 7.0 · TRI-HEMISPHERE OS 2.0</span>
            </div>
            <h1 className="slw-hero-title">{t("empty.greeting", lang)}</h1>
            {!gateLocked && <p className="slw-hero-sub">{t("empty.prompt", lang)}</p>}
            {!gateLocked && (
              <div className="slw-hero-badges" aria-label="Aktywne podsystemy">
                <span className="slw-hero-pill"><span aria-hidden="true">🎙</span> Cinema-Duplex</span>
                <span className="slw-hero-pill"><span aria-hidden="true">🛡</span> Shadow-Proof</span>
                <span className="slw-hero-pill"><span aria-hidden="true">⚡</span> Pełna autonomia</span>
              </div>
            )}
          </div>
          {/* ⚡ Teraz — jedna najlepsza czynność: co, dlaczego, „Zrób" (otwórz ekran) / „Później" */}
          {action && (
            <div className="journal-card slw-hero-card slw-hero-now" style={{ marginTop: 14, padding: "12px 14px", textAlign: "left" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--gold)", letterSpacing: 0.5 }}>⚡ TERAZ</div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 3 }}>{action.what}</div>
              <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.45, marginTop: 3 }}>{action.why}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 9 }}>
                <button
                  className="chip"
                  style={{ borderColor: "var(--gold)" }}
                  onClick={() => { try { localStorage.setItem("jarvis.action.last", action!.id); } catch { /* ignore */ } requestScreen(action!.screen); }}
                >▶ Zrób</button>
                <button
                  className="chip"
                  onClick={() => { try { localStorage.setItem("jarvis.action.last", action!.id); } catch { /* ignore */ } onSuggest(action!.what); }}
                  title="Zajmę się tym w rozmowie"
                >💬 Powiedz jak</button>
              </div>
            </div>
          )}
          {proactive && (
            <div className="journal-card slw-hero-card slw-hero-brief" style={{ marginTop: 14, padding: "10px 12px", textAlign: "left" }}>
              <span style={{ fontSize: 13.5, lineHeight: 1.5 }}>🧭 {proactive}</span>
            </div>
          )}
          {/* 🫀 Puls — żywa inteligencja: inny przy każdym otwarciu + poziom rozproszenia + jeden ruch */}
          {(pulse || entropy) && (
            <div className="journal-card slw-hero-card slw-hero-pulse" style={{ marginTop: 12, padding: "12px 14px", textAlign: "left" }}>
              {pulse && (
                <button
                  onClick={() => onSuggest(pulse!.text)}
                  style={{ all: "unset", cursor: "pointer", display: "block", fontSize: 14, lineHeight: 1.5, fontWeight: 500 }}
                  title="Dotknij — JARVIS zajmie się tym od razu"
                >
                  <span className="pulse-dot" />{pulse.text}
                </button>
              )}
              {entropy && (
                <div style={{ marginTop: pulse ? 11 : 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12 }}>
                    <span className="muted">🧭 Poziom rozproszenia</span>
                    <span className="num-tab" style={{ fontWeight: 700, color: entColor }}>{entropy.level}</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 4, background: "var(--surface-2)", marginTop: 5, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${entropy.score}%`, background: entColor, transition: "width .6s ease" }} />
                  </div>
                  {entropy.score >= 20 && <div className="muted" style={{ fontSize: 12, marginTop: 7, lineHeight: 1.45 }}>💡 {entropy.topFix}</div>}
                </div>
              )}
              {/* 🌗 Zderzacz idei — twórcze połączenie dwóch Twoich wątków; tap → JARVIS rozwija pomysł */}
              {collision && (
                <button
                  onClick={() => onSuggest(`Rozwiń twórczo ten pomysł: ${collision!.spark}`)}
                  style={{ all: "unset", cursor: "pointer", display: "block", marginTop: 10, paddingTop: 9, borderTop: "1px solid var(--line)", fontSize: 12.5, lineHeight: 1.5, color: "var(--text)" }}
                  title="Dotknij — JARVIS rozwinie ten pomysł"
                >
                  🌗 <b>Zderzacz idei:</b> {collision.spark}
                </button>
              )}
            </div>
          )}
          {/* 🪽 Anioł Stróż — żywa karta prowadzenia (tylko gdy mózg odblokowany) */}
          {onSoul && !gateLocked && (() => {
            let whisper: ReturnType<typeof buildGuardianHomeWhisper> | null = null;
            try { whisper = buildGuardianHomeWhisper(loadLifeCompass(), Date.now()); } catch { /* defensywnie */ }
            if (!whisper) return null;
            return (
              <div className="guardian-home-card">
                <div className="guardian-home-badge">{whisper.badge}</div>
                <div className="guardian-home-title">{whisper.title}</div>
                <div className="guardian-home-body muted">{whisper.body}</div>
                <div className="guardian-home-actions">
                  <button type="button" className="chip on" style={{ minHeight: 44 }} onClick={onSoul}>
                    🪽 {whisper.primaryLabel}
                  </button>
                  <button
                    type="button"
                    className="chip"
                    style={{ minHeight: 44 }}
                    onClick={() => {
                      store.setSettings({ personalityMode: "ANIOL_STROZ" });
                      onSuggest(
                        whisper!.chatPrompt ||
                          "Pogadaj ze mną szczerze jak mój anioł stróż i lojalny kumpel — sprawdź jak się mam i pomóż mi mądrze przeżyć ten dzień.",
                      );
                    }}
                  >
                    💬 Pogadaj ze mną
                  </button>
                </div>
              </div>
            );
          })()}
          {/* Dyskretny baner nowej wersji (gdy wykryta na GitHub) */}
          {updateBadge && onUpdate && (
            <button
              type="button"
              className="update-home-banner"
              style={{ minHeight: 44 }}
              onClick={onUpdate}
            >
              <span>✨ Dostępna nowa wersja JARVISA ({updateBadge})</span>
              <strong>Aktualizuj →</strong>
            </button>
          )}
          {/* Kokpit Mocy: 4 główne filary jednym kliknięciem — widoczny dopiero po odblokowaniu silnika AI */}
          {!gateLocked && (onSoul || onMemory || onBoss || onVoice || onForge || onFlow) && (
            <div className="pillars">
              <div className="pillars-tag">Twój anioł stróż, lojalny kumpel i osobisty system mocy — zawsze przy Tobie.</div>
              <div className="pillars-row">
                {onSoul && (
                  <button type="button" className="pillar" style={{ minHeight: 44 }} onClick={onSoul}>
                    <span className="pillar-ico">🪽</span><b>Anioł Stróż</b><small>kompas i wartości</small>
                  </button>
                )}
                {onFlow && (
                  <button type="button" className="pillar" style={{ minHeight: 44 }} onClick={onFlow}>
                    <span className="pillar-ico">⚡</span><b>Tryb Flow</b><small>skupienie i rytm</small>
                  </button>
                )}
                {onForge && (
                  <button type="button" className="pillar" style={{ minHeight: 44 }} onClick={onForge}>
                    <span className="pillar-ico">⚒</span><b>Forge</b><small>autonomiczny kod</small>
                  </button>
                )}
                {onBoss && (
                  <button type="button" className="pillar" style={{ minHeight: 44 }} onClick={onBoss}>
                    <span className="pillar-ico">⬢</span><b>Szef</b><small>zrób za mnie</small>
                  </button>
                )}
                {!onSoul && onMemory && (
                  <button type="button" className="pillar" style={{ minHeight: 44 }} onClick={onMemory}>
                    <span className="pillar-ico">🧠</span><b>Pamięta</b><small>zna Twoje życie</small>
                  </button>
                )}
                {!onForge && !onFlow && !onSoul && onVoice && (
                  <button type="button" className="pillar" style={{ minHeight: 44 }} onClick={onVoice}>
                    <span className="pillar-ico">🎙</span><b>Rozmawia</b><small>naturalnie, głosem</small>
                  </button>
                )}
              </div>
            </div>
          )}

          {gateLocked && readiness ? (
            <ReadinessGate
              snapshot={readiness}
              onOpenQrPair={onOpenQrPair}
              onOpenTasks={onOpenTasks}
              onOpenSettings={onOpenKeys}
            />
          ) : gateLocked ? (
            <div className="home-setup-card">
              <p className="home-setup-note">{t("empty.needsSetup", lang)}</p>
              <div className="home-setup-actions">
                <button
                  type="button"
                  className="btn primary"
                  style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                  onClick={async () => {
                    toast("✨ Wykrywam lokalną Ollamę, głos i ustawienia…");
                    const res = await runAutonomousZeroFrictionSetup();
                    toast(res.summary);
                  }}
                >
                  ✨ {t("empty.autoSetup", lang)}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                  onClick={async () => {
                    if (hasColabApiCredentials()) {
                      toast("🚀 Uruchamiam serwer Google Colab GPU w chmurze…");
                      const res = await startAndConnectColabAuto();
                      toast(res.ok ? `🚀 ${res.message}` : `⚠ ${res.message}`);
                    } else {
                      const res = await connectColabFromClipboard();
                      toast(res.ok ? `🚀 ${res.message}` : `⚠ ${res.message}`);
                    }
                  }}
                >
                  🚀 {hasColabApiCredentials() ? t("empty.startColab", lang) : t("empty.connectColab", lang)}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                  onClick={() => onOpenKeys?.()}
                >
                  ⚙ Ustawienia serwerów
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ width: "auto", marginTop: 0, minHeight: 44 }}
                  onClick={async () => {
                    const res = await runAutonomousZeroFrictionSetup({ allowWebllmFallback: true });
                    toast(res.summary);
                  }}
                >
                  📱 {t("empty.startOffline", lang)}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="chips" style={{ justifyContent: "center", flexWrap: "wrap", marginTop: 14 }}>
                {suggestions.map((sg) => (
                  <button key={sg} className="chip" onClick={() => onSuggest(sg)}>
                    {sg}
                  </button>
                ))}
              </div>

              {/* 4 czytelne karty startowe — aktywne dopiero, gdy silnik AI przeszedł wszystkie 4 etapy gotowości */}
              <div className="starter-section" aria-label={t("empty.startersTitle", lang)}>
                <div className="starter-section-label">{t("empty.startersTitle", lang)}</div>
                <div className="starter-grid">
                  <button
                    type="button"
                    className="starter-card is-pioneer"
                    onClick={() =>
                      onSuggest(
                        "plan: Najpierw sprawdź profil mojego komputera (workstation_profile) i zasoby RAM/dysku, potem oceń uruchomione narzędzia lokalne i wypisz 3 najcenniejsze rzeczy, które mogę dziś zautomatyzować.",
                      )
                    }
                  >
                    <span className="starter-ico"><Zap size={17} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="starter-copy">
                      <strong>⚡ Wieloetapowy Audyt PC i Pracy</strong>
                      <small>Plan krok po kroku + realne narzędzia + dowody</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="starter-card"
                    onClick={() =>
                      onSuggest(
                        "Sprawdź stan platformy ImPULS Finanse | Akademia (impuls_status) oraz podsumuj najważniejsze zadania i aktywne sprawy na dziś.",
                      )
                    }
                  >
                    <span className="starter-ico"><Globe size={17} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="starter-copy">
                      <strong>🏢 Patrol ImPULS Akademia</strong>
                      <small>Produkcja Oracle, CRM, płatności i AdBot 4.0</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="starter-card"
                    onClick={() =>
                      onSuggest(
                        "Wylistuj najnowsze dokumenty (PDF, DOCX, XLSX) w moim katalogu ~/MojeDane i ~/Dokumenty i zapytaj, który mam odczytać lub przekonwertować.",
                      )
                    }
                  >
                    <span className="starter-ico"><FileText size={17} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="starter-copy">
                      <strong>📄 Czytnik PDF / Excel / Word</strong>
                      <small>Odczyt, analiza i konwersja dokumentów lokalnie</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="starter-card"
                    onClick={() => onSuggest(t("empty.starter.planPrompt", lang))}
                  >
                    <span className="starter-ico"><Calendar size={17} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="starter-copy">
                      <strong>{t("empty.starter.plan", lang)}</strong>
                      <small>{t("empty.starter.planDesc", lang)}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="starter-card"
                    onClick={() => onSuggest(t("empty.starter.offerPrompt", lang))}
                  >
                    <span className="starter-ico"><Mail size={17} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="starter-copy">
                      <strong>{t("empty.starter.offer", lang)}</strong>
                      <small>{t("empty.starter.offerDesc", lang)}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="starter-card"
                    onClick={() => (onGalaxy ? onGalaxy() : requestScreen("galaxy"))}
                  >
                    <span className="starter-ico"><Orbit size={17} strokeWidth={1.9} aria-hidden="true" /></span>
                    <span className="starter-copy">
                      <strong>{t("empty.starter.galaxy", lang)}</strong>
                      <small>{t("empty.starter.galaxyDesc", lang)}</small>
                    </span>
                  </button>
                </div>
              </div>

              <p className="muted" style={{ marginTop: 16, fontSize: 12.5, lineHeight: 1.6 }}>
                {t("empty.hint", lang)}
              </p>
            </>
          )}
          {/* Nawyk: seria dni + dowód, że inwestycja procentuje. */}
          {(streak >= 2 || recap) && (
            <p style={{ marginTop: 10, fontSize: 12.5, color: "var(--text-dim)" }}>
              {streak >= 2 && <b style={{ color: "var(--gold)" }}>🔥 {streak} dni z rzędu</b>}
              {streak >= 2 && recap ? " · " : ""}
              {recap}
            </p>
          )}
          {/* Przewagi nad ChatGPT/Gemini — widoczne od pierwszej sekundy. */}
          <p style={{ marginTop: 10, fontSize: 12, letterSpacing: 0.25, color: "var(--cyan-dim)", opacity: 0.9 }}>
            {t("edge.badges", lang)}
          </p>
        </div>
        <div ref={endRef} />
      </div>
    );
  }

  return (
    <div className="convo" ref={scrollRef} onScroll={onScroll}>
      {messages.map((m) => (
        <MessageBubble
          key={m.id}
          m={m}
          isLive={m.id === liveId}
          isLastAssistant={m.id === lastAssistantId}
          onRetry={onRetry}
          onTrimAndRetry={onTrimAndRetry}
        />
      ))}
      {interim && <div className="bubble user">{interim}</div>}
      {thinking && !interim && (
        <div className="bubble assistant typing" aria-label="JARVIS pisze">
          <span className="typing-dots"><i /><i /><i /></span>
        </div>
      )}
      {readiness && !readiness.isChatUnlocked && !thinking && (
        <ReadinessGate
          snapshot={readiness}
          onOpenQrPair={onOpenQrPair}
          onOpenTasks={onOpenTasks}
          onOpenSettings={onOpenKeys}
        />
      )}
      <div ref={endRef} />
      {showJump && (
        <button
          className="btn"
          onClick={jumpToLatest}
          style={{ position: "sticky", bottom: 8, alignSelf: "center", width: "auto", padding: "6px 14px", fontSize: 13, borderRadius: 999, boxShadow: "0 2px 10px rgba(0,0,0,.3)" }}
          aria-label="Przewiń do najnowszej wiadomości"
        >
          ↓ Najnowsze
        </button>
      )}
    </div>
  );
}
