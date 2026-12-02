import { useEffect, useMemo, useState } from "react";
import { store } from "../lib/store";
import { PROVIDERS, autoPick } from "../lib/providers/registry";
import { hasUsableBrain } from "../lib/brain";
import { speak } from "../lib/voice";
import { cue } from "../lib/feedback";
import { brand } from "../lib/brand";
import { connectAnything, runAutonomousZeroFrictionSetup, runSilentBootAutoHeal } from "../lib/autoSetup";
import { connectColabFromClipboard } from "../lib/colabConnect";
import { COLAB_NOTEBOOK_URL } from "../lib/jarvisLiveClient";
import { ensureMicPermission } from "../lib/mic";

// Pierwsze uruchomienie: 3 kroki — (1) mózg AI (klucz, Colab, Ollama lub 0 zł offline),
// (2) głos, mikrofon i charakter, (3) krótki przewodnik. Pomijalny w każdej chwili.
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
  { icon: "🎙", text: "Mów albo pisz po polsku — JARVIS sam tworzy zadania, pamięta kontekst i otwiera moduły." },
  { icon: "🌌", text: "Galaktyka 3D i Split-View — widzisz zadania, projekty, GPU i mapę wiedzy obok rozmowy." },
  { icon: "☎", text: "Rozmowa Live 3.0 — naciśnij słuchawkę i rozmawiaj płynnie jak z człowiekiem, bez limitów." },
  { icon: "🚀", text: "Google Colab GPU & Modal — uruchamiasz najmocniejsze modele jednym kliknięciem z wnętrza aplikacji." },
  { icon: "🔐", text: "Pełna prywatność — Twoje dane i kopie zapasowe zostają na Twoim urządzeniu." },
];

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [key, setKey] = useState("");
  const [keyMsg, setKeyMsg] = useState("");
  const [testing, setTesting] = useState(false);
  const [autoDetectedReady, setAutoDetectedReady] = useState(() => hasUsableBrain());
  const [micMsg, setMicMsg] = useState("");
  const [name, setName] = useState(store.settings.userName === "Sir" ? "" : store.settings.userName);
  const [persona, setPersona] = useState(store.settings.persona || "classic");

  const builtIn = useMemo(() => autoPick(store.settings.keys), []);

  // Na starcie cicho sprawdź lokalną Ollamę / aktywny Colab / napraw głos — zero klikania!
  useEffect(() => {
    let alive = true;
    void runSilentBootAutoHeal().then(() => {
      if (alive && hasUsableBrain()) setAutoDetectedReady(true);
    });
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

  const addKey = async () => {
    const k = key.trim();
    if (!k) return;
    setTesting(true);
    setKeyMsg("Rozpoznaję usługę (klucz API / Google Colab / Ollama) i łączę…");
    const res = await connectAnything(k);
    setTesting(false);
    setKeyMsg(res.message);
    if (res.ok) {
      setAutoDetectedReady(true);
      setTimeout(next, 650);
    }
  };

  const handleAutoSetup = async (allowOffline = false) => {
    setTesting(true);
    setKeyMsg(allowOffline ? "Włączam tryb offline 0 zł (bez klucza)…" : "Wykrywam lokalną Ollamę, Colab, głos i mowę…");
    const res = await runAutonomousZeroFrictionSetup({ allowWebllmFallback: allowOffline, tryClipboardColab: false });
    setTesting(false);
    setKeyMsg(res.summary);
    if (res.ok) {
      setAutoDetectedReady(true);
      setTimeout(next, 750);
    }
  };

  const handleColabOneClick = async () => {
    setTesting(true);
    setKeyMsg("Sprawdzam schowek pod kątem kodu jarvis-colab://…");
    const res = await connectColabFromClipboard();
    setTesting(false);
    if (res.ok) {
      setKeyMsg(`🚀 ${res.message}`);
      setAutoDetectedReady(true);
      setTimeout(next, 650);
    } else {
      setKeyMsg(`${res.message} Możesz otworzyć gotowy notebook 1-KLIK poniżej.`);
    }
  };

  const tryVoice = () => {
    const n = name.trim() || store.settings.userName;
    speak(`Witaj, ${n}. Systemy online. Jestem do usług.`, { ...store.settings, persona, speak: true });
  };

  const tryMic = async () => {
    setMicMsg("Sprawdzam dostęp do mikrofonu…");
    const ok = await ensureMicPermission();
    setMicMsg(ok ? "✅ Mikrofon działa! Rozmowa głosowa jest gotowa." : "⚠ Brak zgody na mikrofon — zezwól w oknie systemu/przeglądarki.");
  };

  return (
    <div className="onboard">
      <div className={`onboard-card ${leaving ? "leave" : "enter"}`}>
        {step === 0 && (
          <>
            <div className="onboard-orb" />
            <h1>{brand()}</h1>
            <p className="onboard-sub">Twój osobisty system AI — prosty start bez technicznych barier.</p>
            {(builtIn || autoDetectedReady) ? (
              <>
                <p className="onboard-ok">
                  ✅ Mózg AI gotowy{builtIn ? `: ${PROVIDERS[builtIn.provider].label}` : " (wykryty automatycznie)"}
                </p>
                <button className="btn primary onboard-cta" onClick={next}>Dalej — wybierz głos →</button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn primary onboard-cta"
                  style={{ width: "100%", minHeight: 48, marginBottom: 10 }}
                  disabled={testing}
                  onClick={() => void handleAutoSetup(true)}
                >
                  {testing ? "⏳ Włączam…" : "📱 Zacznij od razu bez klucza (0 zł)"}
                </button>
                <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.5, marginBottom: 8 }}>
                  Masz klucz{" "}
                  <b>Modal 72B</b>, darmowy{" "}
                  <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style={{ color: "var(--cyan)" }}>
                    Gemini
                  </a>
                  {" / "}
                  <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" style={{ color: "var(--cyan)" }}>
                    Groq
                  </a>
                  {" "}lub token Google Colab? Wklej poniżej — JARVIS sam go rozpozna:
                </p>
                <div style={{ display: "flex", gap: 8, width: "100%" }}>
                  <input
                    value={key}
                    placeholder="Wklej klucz AI lub token…"
                    onChange={(e) => setKey(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addKey()}
                    style={{ flex: 1, minWidth: 0, minHeight: 44 }}
                  />
                  <button className="btn primary" style={{ width: "auto", marginTop: 0, minHeight: 44 }} onClick={addKey} disabled={!key.trim() || testing}>
                    {testing ? "⏳" : "Połącz"}
                  </button>
                </div>

                <details style={{ width: "100%", marginTop: 10 }}>
                  <summary className="muted" style={{ cursor: "pointer", fontSize: 12, padding: "4px 0" }}>
                    ⚙ Więcej opcji (Google Colab / lokalny serwer PC) ▾
                  </summary>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", width: "100%", marginTop: 8 }}>
                    <button type="button" className="btn" style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12, padding: "8px 11px" }} disabled={testing} onClick={() => void handleAutoSetup(false)}>
                      ✨ Wykryj lokalny serwer
                    </button>
                    <button type="button" className="btn" style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12, padding: "8px 11px" }} disabled={testing} onClick={() => void handleColabOneClick()}>
                      🚀 Połącz Colab ze schowka
                    </button>
                    <a
                      className="btn"
                      href={COLAB_NOTEBOOK_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ width: "auto", marginTop: 0, minHeight: 44, fontSize: 12, padding: "8px 11px", textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                    >
                      ↗ Otwórz Colab 1-KLIK
                    </a>
                  </div>
                </details>

                {keyMsg && <p className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>{keyMsg}</p>}
                <button className="onboard-skip" onClick={next}>Pomiń — ustawię później</button>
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
