import { useEffect, useRef, useState } from "react";
import {
  getAutonomyProfile,
  isRestrictedPhoneTarget,
  registerPendingConsentDismiss,
  setAutonomyProfile,
  type ConsentRequest,
} from "../lib/permissions";
import { createListener, isSpeechSupported, speak, stopSpeaking, type VoiceListener } from "../lib/voice";
import { parseStrictActionVoiceConsent, parseVoiceConsent } from "../lib/voiceConsent";
import { currentVoiceOwner } from "../lib/voiceSession";
import { feedback } from "../lib/feedback";
import { store } from "../lib/store";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";

const LABELS: Record<string, string> = {
  make_call: "Zadzwonić",
  send_sms: "Wysłać SMS",
  call_contact: "Zadzwonić do kontaktu",
  text_contact: "Wysłać SMS do kontaktu",
  smart_home: "Sterować urządzeniem smart home",
  run_scene: "Uruchomić scenę",
  open_service: "Otworzyć aplikację/usługę",
  navigate_to: "Uruchomić nawigację",
  gmail_send: "Wysłać e-mail",
  gmail_reply: "Odpowiedzieć na e-mail",
  gcal_add: "Dodać wydarzenie do kalendarza",
  android_open_app: "Otworzyć aplikację w telefonie",
  add_task: "Dodać zadanie",
  add_note: "Zapisać notatkę",
  add_reminder: "Ustawić przypomnienie",
  add_shopping_item: "Dodać do listy zakupów",
  add_calendar_event: "Dodać wydarzenie do kalendarza",
  remember_fact: "Zapamiętać informację o Tobie",
  create_scene: "Zapisać scenę",
  complete_task: "Oznaczyć zadanie jako zrobione",
};

interface HumanRow {
  icon: string;
  label: string;
  value: string;
}

function formatHumanRows(tool: string, input: unknown): HumanRow[] | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const r = input as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === "string" ? r[k].trim() : "");
  const rows: HumanRow[] = [];

  if (tool === "send_sms") {
    const num = str("number") || str("phone") || str("to");
    const body = str("body") || str("text");
    if (num) rows.push({ icon: "📱", label: "Numer", value: num });
    if (body) rows.push({ icon: "💬", label: "Treść", value: body });
    return rows.length ? rows : null;
  }
  if (tool === "text_contact") {
    const name = str("name");
    const body = str("body") || str("text");
    if (name) rows.push({ icon: "👤", label: "Kontakt", value: name });
    if (body) rows.push({ icon: "💬", label: "Treść", value: body });
    return rows.length ? rows : null;
  }
  if (tool === "make_call" || tool === "call_contact") {
    const target = str("number") || str("phone") || str("name");
    if (target) rows.push({ icon: "📞", label: tool === "call_contact" ? "Kontakt" : "Numer", value: target });
    return rows.length ? rows : null;
  }
  if (tool === "gmail_send" || tool === "gmail_reply") {
    const to = str("to");
    const subject = str("subject");
    const body = str("body");
    if (to) rows.push({ icon: "✉️", label: "Do", value: to });
    if (subject) rows.push({ icon: "📝", label: "Temat", value: subject });
    if (body) rows.push({ icon: "💬", label: "Treść", value: body.slice(0, 140) + (body.length > 140 ? "…" : "") });
    return rows.length ? rows : null;
  }
  if (tool === "navigate_to") {
    const dest = str("destination");
    if (dest) rows.push({ icon: "🗺️", label: "Cel", value: dest });
    return rows.length ? rows : null;
  }
  if (tool === "open_service" || tool === "android_open_app") {
    const app = str("service") || str("name") || str("app");
    const query = str("query");
    if (app) rows.push({ icon: "📱", label: "Aplikacja", value: app });
    if (query) rows.push({ icon: "🔎", label: "Szukaj", value: query });
    return rows.length ? rows : null;
  }
  return null;
}

export default function PermissionDialog({
  req,
  onDecision,
}: {
  req: ConsentRequest;
  onDecision: (allow: boolean, remember: boolean) => void;
}) {
  const [remember, setRemember] = useState(false);
  const [listening, setListening] = useState(false);
  const rememberRef = useRef(false);
  rememberRef.current = remember;
  // Współdzielona blokada: i głos, i kliknięcie przycisku idą przez nią, więc
  // onDecision nie odpali się dwa razy (wyścig głos ↔ przycisk).
  const decidedRef = useRef(false);
  const finish = (allow: boolean, rememberFlag: boolean) => {
    if (decidedRef.current) return;
    decidedRef.current = true;
    onDecision(allow, rememberFlag);
  };
  useEscape(() => finish(false, false));
  const dialogTrap = useModalFocusTrap();
  const label = LABELS[req.tool] ?? req.tool;
  const humanRows = formatHumanRows(req.tool, req.input);
  const summary = JSON.stringify(req.input ?? {}, null, 0).slice(0, 200);
  const canOfferFullAuto =
    store.settings.requireConsentAlways !== true &&
    !isRestrictedPhoneTarget(req.tool, req.input) &&
    getAutonomyProfile() !== "UNRESTRICTED";

  // Zarejestruj aktywny dialog, aby głos z LiveOverlay / Rozmowy mógł od razu kliknąć Zezwól lub Odmów.
  useEffect(() => {
    registerPendingConsentDismiss((allow) => finish(allow, rememberRef.current));
    return () => {
      registerPendingConsentDismiss(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Potwierdzanie głosem (half-duplex): JARVIS NAJPIERW kończy mówić, dopiero potem nasłuchuje —
  // i akceptuje TYLKO jednoznaczne „tak"/„potwierdzam"/„akceptuj"/„nie". Gdy Rozmowa na żywo
  // (LiveOverlay) już trzyma mikrofon, to ona przechwytuje głos i klika przycisk bez konfliktu audio.
  useEffect(() => {
    feedback("tap");
    if (!store.settings.voiceConfirm) return;
    if (currentVoiceOwner() === "live") {
      setListening(true);
      return;
    }
    if (!isSpeechSupported()) return;
    let decided = false;
    let listener: VoiceListener | null = null;
    let startTimer: ReturnType<typeof setTimeout> | null = null;
    let deadline: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const decide = (allow: boolean) => {
      if (decided) return;
      decided = true;
      if (deadline) clearTimeout(deadline);
      listener?.stop();
      stopSpeaking();
      finish(allow, rememberRef.current);
    };
    const beginListening = () => {
      if (cancelled || decided) return;
      listener = createListener({
        wakeWord: false,
        onError: () => { decided = true; setListening(false); },
        onFinal: (t) => {
          const isStrictHighRisk = Boolean(req.freshOnly || req.risk === "outbound");
          const r = isStrictHighRisk ? parseStrictActionVoiceConsent(t).decision : parseVoiceConsent(t);
          if (r === "yes") decide(true);
          else if (r === "no") decide(false);
          else listener?.start(); // niejasne — słuchaj dalej (do timeoutu)
        },
        onEnd: () => { if (!decided) listener?.start(); },
      });
      setListening(true);
      listener.start();
      // Bezpiecznik: brak jednoznacznej odpowiedzi w 20 s → traktuj jak odmowę (fail-safe).
      deadline = setTimeout(() => decide(false), 20_000);
    };
    // Poczekaj aż TTS skończy (Promise), po czym krótki bufor ciszy, dopiero wtedy nasłuch.
    const strictPrompt = Boolean(req.freshOnly || req.risk === "outbound");
    const promptMsg = strictPrompt
      ? `${label}? Powiedz jednoznacznie: zatwierdzam publikację lub wysłanie, albo powiedz nie.`
      : `${label}? Powiedz potwierdzam, akceptuj albo nie.`;
    speak(promptMsg, { ...store.settings, speak: true })
      .catch(() => {})
      .then(() => { if (!cancelled && !decided) startTimer = setTimeout(beginListening, 350); });
    return () => {
      cancelled = true;
      decided = true;
      if (startTimer) clearTimeout(startTimer);
      if (deadline) clearTimeout(deadline);
      listener?.stop();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="sheet" data-dialog="true" style={{ zIndex: 60 }}>
      <div {...dialogTrap} className="panel" role="dialog" aria-modal="true" aria-label="Zgoda na akcję" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>🔐 Zgoda na akcję</h2>
            <button type="button" className="panel-close" onClick={() => finish(false, false)} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <p style={{ fontSize: 17, margin: "4px 0 10px" }}>
            JARVIS chce: <b style={{ color: "var(--gold)" }}>{label}</b>
            {req.risk === "outbound" && <span className="muted"> · akcja zewnętrzna</span>}
          </p>
          {humanRows ? (
            <div
              style={{
                background: "var(--bg)",
                border: "1px solid var(--line)",
                borderRadius: 12,
                padding: "10px 12px",
                marginBottom: 10,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                fontSize: 13.5,
              }}
            >
              {humanRows.map((row, idx) => (
                <div key={idx} style={{ display: "flex", gap: 8, alignItems: "baseline", wordBreak: "break-word" }}>
                  <span style={{ opacity: 0.85, flexShrink: 0 }}>{row.icon} <b>{row.label}:</b></span>
                  <span>{row.value}</span>
                </div>
              ))}
            </div>
          ) : summary !== "{}" ? (
            <pre
              style={{
                background: "var(--bg)",
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: 10,
                fontSize: 12,
                color: "var(--text-dim)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {summary}
            </pre>
          ) : null}
          {listening && (
            <p className="muted" style={{ margin: "0 0 8px" }}>
              {req.freshOnly || req.risk === "outbound"
                ? <>🎙 Powiedz jednoznacznie „<b>zatwierdzam publikację/wysłanie</b>” albo „<b>nie/anuluj</b>” (samo „tak”/„okej” nie wystarcza).</>
                : <>🎙 Powiedz „<b>tak</b>" albo „<b>nie</b>" — lub użyj przycisków.</>}
            </p>
          )}
          {!req.freshOnly && <label className="row" style={{ cursor: "pointer" }}>
            <span>Zapamiętaj zgodę dla tej akcji</span>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              style={{ width: 20, height: 20 }}
            />
          </label>}
          {canOfferFullAuto ? (
            <div style={{ marginTop: 6 }}>
              <button
                type="button"
                className="btn primary"
                style={{
                  width: "100%",
                  minHeight: 48,
                  marginTop: 0,
                  background: "linear-gradient(135deg, #16a34a, #0ea5e9)",
                  border: "none",
                  fontWeight: 700,
                }}
                onClick={() => {
                  setAutonomyProfile("UNRESTRICTED");
                  store.setSettings({ bossFullAccess: true, requireConsentAlways: false });
                  finish(true, false);
                }}
              >
                🔓 Zezwól na wszystko (bez klikania Akceptuj)
              </button>
              <p className="muted" style={{ fontSize: 11.5, margin: "6px 0 0", lineHeight: 1.35 }}>
                Włącza pełne uprawnienia właściciela dla pulpitu, telefonu, narzędzi systemu, Dual-Cortex i Voice Live. Pola haseł i 112 pozostają chronione.
              </p>
            </div>
          ) : req.freshOnly ? (
            <p className="muted">Ta decyzja dotyczy tylko tej konkretnej akcji.</p>
          ) : null}
        </div>
        <div className="panel-foot" style={{ display: "flex", gap: 8 }}>
          <button className="btn" style={{ flex: 1, minHeight: 44 }} onClick={() => finish(false, false)}>
            Odmów
          </button>
          <button className={canOfferFullAuto ? "btn" : "btn primary"} style={{ flex: 1, minHeight: 44 }} onClick={() => finish(true, remember)}>
            {canOfferFullAuto ? "Zezwól tylko raz" : "Zezwól"}
          </button>
        </div>
      </div>
    </div>
  );
}
