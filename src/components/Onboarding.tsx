import { useEffect, useState } from "react";
import { store } from "../lib/store";
import { speak } from "../lib/voice";
import { cue } from "../lib/feedback";
import { brand } from "../lib/brand";
import { connectAnything, looksLikeConnectInput, runSilentBootAutoHeal } from "../lib/autoSetup";
import {
  activateBuiltInAiOneClick,
  computeReadinessSnapshot,
  ensureBrainReadyAutomatically,
  subscribeReadiness,
  verifyActiveBrainLive,
} from "../lib/readinessGate";
import { ensureMicPermission } from "../lib/mic";

// Pierwsze uruchomienie: 3 czytelne kroki bez ręcznego wpisywania kluczy API:
// (1) uruchomienie i prawdziwy test gotowości silnika AI, (2) głos i charakter, (3) start.
const FLAG = "jarvis.onboarded.v1";
export const needsOnboarding = (): boolean => {
  try {
    return !localStorage.getItem(FLAG);
  } catch {
    return false;
  }
};
const markDone = () => {
  try {
    localStorage.setItem(FLAG, String(Date.now()));
  } catch {
    /* ignore */
  }
};

const PERSONAS = [
  { id: "classic", icon: "🎩", name: "Klasyczny", desc: "elegancki, rzeczowy partner" },
  { id: "operator", icon: "🎯", name: "Operator", desc: "minimum słów, maksimum konkretu" },
  { id: "warm", icon: "🤗", name: "Ciepły", desc: "wspierający i empatyczny" },
  { id: "witty", icon: "😏", name: "Błyskotliwy", desc: "suchy humor, żywa rozmowa" },
];

const TOUR = [
  { icon: "🎙", text: "Mów albo pisz po polsku — JARVIS sam tworzy zadania, wysyła SMS i pamięta kontekst." },
  { icon: "🔒", text: "Czat i funkcje otwierają się dopiero wtedy, gdy silnik AI przejdzie test na żywo." },
  { icon: "☎", text: "Rozmowa Live — naciśnij słuchawkę i rozmawiaj płynnie jak z człowiekiem." },
  { icon: "⚡", text: "Zero ręcznego wpisywania kluczy — działa od razu po 1 kliknięciu albo sparowaniu QR." },
  { icon: "🔐", text: "Twoje zadania, notatki i kopie zapasowe zostają bezpiecznie na Twoim urządzeniu." },
];

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [testing, setTesting] = useState(false);
  const [snap, setSnap] = useState(() => computeReadinessSnapshot());
  const [micMsg, setMicMsg] = useState("");
  const [name, setName] = useState(store.settings.userName === "Sir" ? "" : store.settings.userName);
  const [persona, setPersona] = useState(store.settings.persona || "classic");

  useEffect(() => subscribeReadiness(setSnap), []);

  // Na starcie cicho wykryj i zweryfikuj lokalny lub sparowany serwer — bez żadnych formularzy API!
  useEffect(() => {
    let alive = true;
    void (async () => {
      await runSilentBootAutoHeal().catch(() => {});
      if (!alive) return;
      await ensureBrainReadyAutomatically().catch(() => {});
    })();
    return () => { alive = false; };
  }, []);

  const next = () => {
    cue("confirm");
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      setStep((s) => s + 1);
    }, 180);
  };

  const finish = () => {
    if (name.trim()) store.setSettings({ userName: name.trim() });
    store.setSettings({ persona });
    markDone();
    cue("wake");
    onDone();
  };

  const handleOneClickStart = async () => {
    setTesting(true);
    setStatusMsg("⏳ Uruchamiam wbudowane AI i sprawdzam połączenie na żywo…");
    const res = await activateBuiltInAiOneClick();
    setTesting(false);
    setStatusMsg(res.message);
    if (res.ok) {
      setTimeout(next, 550);
    }
  };

  const handleClipboardPair = async () => {
    setTesting(true);
    setStatusMsg("⏳ Sprawdzam schowek pod kątem linku parowania…");
    try {
      const clip = (await navigator.clipboard?.readText?.())?.trim() || "";
      if (!clip || !looksLikeConnectInput(clip)) {
        setTesting(false);
        setStatusMsg("Brak linku parowania w schowku — kliknij powyżej „Włącz wbudowane AI”, aby zacząć od razu.");
        return;
      }
      const conn = await connectAnything(clip);
      if (conn.ok) {
        setStatusMsg("⏳ Sprawdzam odpowiedź sparowanego serwera…");
        const ok = await verifyActiveBrainLive({ force: true });
        setTesting(false);
        if (ok) {
          setStatusMsg("✅ Serwer sparowany i gotowy!");
          setTimeout(next, 550);
        } else {
          setStatusMsg("Serwer zapisany — trwa jego wybudzanie. Możesz też zacząć od razu na wbudowanym AI.");
        }
      } else {
        setTesting(false);
        setStatusMsg("Nie rozpoznano danych w schowku — użyj przycisku „Włącz wbudowane AI”.");
      }
    } catch {
      setTesting(false);
      setStatusMsg("Użyj przycisku „Włącz wbudowane AI”, aby zacząć bez konfiguracji.");
    }
  };

  const tryVoice = () => {
    const n = name.trim() || store.settings.userName;
    speak(`Witaj, ${n}. Systemy sprawdzone i gotowe.`, { ...store.settings, persona, speak: true });
  };

  const tryMic = async () => {
    setMicMsg("Sprawdzam dostęp do mikrofonu…");
    const ok = await ensureMicPermission();
    setMicMsg(ok ? "✅ Mikrofon działa! Rozmowa głosowa jest gotowa." : "⚠ Brak zgody na mikrofon — zezwól w oknie systemu.");
  };

  return (
    <div className="onboard">
      <div className={`onboard-card ${leaving ? "leave" : "enter"}`}>
        {step === 0 && (
          <>
            <div className="onboard-orb" />
            <h1>{brand()}</h1>
            <p className="onboard-sub">Gotowy do rozmowy dopiero po sprawdzeniu połączenia — zero ręcznego wpisywania kluczy.</p>
            {snap.isChatUnlocked ? (
              <>
                <p className="onboard-ok">
                  ✅ Gotowy do pracy: {snap.engineLabel}
                </p>
                <button className="btn primary onboard-cta" style={{ minHeight: 48 }} onClick={next}>
                  Dalej — ustaw głos →
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn primary onboard-cta"
                  style={{ width: "100%", minHeight: 50, marginBottom: 10, fontSize: 14, fontWeight: 700 }}
                  disabled={testing || snap.stage === "verifying"}
                  onClick={() => void handleOneClickStart()}
                >
                  {testing || snap.stage === "verifying"
                    ? "⏳ Sprawdzam połączenie na żywo…"
                    : "⚡ Włącz wbudowane AI (1 klik · 0 zł)"}
                </button>

                <button
                  type="button"
                  className="btn"
                  style={{ width: "100%", minHeight: 44, marginTop: 0, fontSize: 12.5 }}
                  disabled={testing}
                  onClick={() => void handleClipboardPair()}
                >
                  📋 Mam skopiowany link parowania (połącz automatycznie)
                </button>

                {(statusMsg || snap.stage === "waking") && (
                  <p className="muted" style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.45 }}>
                    {statusMsg || snap.explanation}
                  </p>
                )}
              </>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <h1>Głos i charakter</h1>
            <p className="onboard-sub">Jak JARVIS ma się do Ciebie zwracać i jakim być?</p>
            <input
              value={name}
              placeholder="Twoje imię (np. Marcin)"
              onChange={(e) => setName(e.target.value)}
              style={{ width: "100%" }}
            />
            <div className="onboard-personas">
              {PERSONAS.map((p) => (
                <button
                  key={p.id}
                  className={`onboard-persona ${persona === p.id ? "on" : ""}`}
                  onClick={() => setPersona(p.id)}
                >
                  <span style={{ fontSize: 22 }}>{p.icon}</span>
                  <b>{p.name}</b>
                  <span className="muted" style={{ fontSize: 11 }}>{p.desc}</span>
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, width: "100%" }}>
              <button type="button" className="btn" style={{ flex: 1 }} onClick={tryVoice}>🔊 Posłuchaj głosu</button>
              <button type="button" className="btn" style={{ flex: 1 }} onClick={() => void tryMic()}>🎙 Sprawdź mikrofon</button>
            </div>
            {micMsg && <p className="muted" style={{ marginTop: 6, fontSize: 12 }}>{micMsg}</p>}
            <button className="btn primary onboard-cta" onClick={next}>Dalej →</button>
          </>
        )}

        {step === 2 && (
          <>
            <h1>Wszystko gotowe</h1>
            <div className="onboard-tour">
              {TOUR.map((t, i) => (
                <div key={i} className="onboard-tip" style={{ animationDelay: `${i * 90}ms` }}>
                  <span style={{ fontSize: 20, width: 30 }}>{t.icon}</span>
                  <span>{t.text}</span>
                </div>
              ))}
            </div>
            <button className="btn primary onboard-cta" onClick={finish}>🚀 Uruchom JARVIS</button>
          </>
        )}

        <div className="onboard-dots">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`onboard-dot ${i === step ? "on" : ""}`} />
          ))}
        </div>
        <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>© 2026 Artur Józefczak · Wszelkie prawa zastrzeżone</div>
      </div>
    </div>
  );
}
