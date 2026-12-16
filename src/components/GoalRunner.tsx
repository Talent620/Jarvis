import { useRef, useState } from "react";
import { executeMultiStepGoal, type MultiStepRunSnapshot } from "../lib/multiStepEngine";
import MultiStepCard from "./MultiStepCard";
import Modal from "./Modal";

const EXAMPLES = [
  "Sprawdź parametry tego komputera, zainstalowane narzędzia i poleć 3 ulepszenia pracy",
  "Zrób pełny audyt projektu ImPULS Akademia (zdrowie, CRM, kampanie) i wypisz plan na dziś",
  "Przygotuj plan wejścia na rynek: 3 kanały, budżet i pierwsze kroki na 30 dni",
];

export default function GoalRunner({ onClose }: { onClose: () => void }) {
  const [goal, setGoal] = useState("");
  const [allowTools, setAllowTools] = useState(true);
  const [busy, setBusy] = useState(false);
  const [runSnap, setRunSnap] = useState<MultiStepRunSnapshot | null>(null);
  const [err, setErr] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const run = async (g0?: string) => {
    const g = (g0 ?? goal).trim();
    if (busy || !g) return;
    if (g0) setGoal(g0);
    setBusy(true);
    setErr("");
    setRunSnap(null);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const finalSnap = await executeMultiStepGoal(g, {
        signal: ctrl.signal,
        allowTools,
        maxSteps: 7,
        onUpdate: (snap) => setRunSnap(snap),
      });
      setRunSnap(finalSnap);
    } catch (e) {
      setErr(
        e instanceof Error && e.message
          ? e.message
          : "Nie udało się zrealizować celu — sprawdź, czy mózg AI odpowiada (otwórz 🛡 Strażnika).",
      );
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const stop = () => {
    try {
      abortRef.current?.abort();
    } catch {
      /* ignore */
    }
  };

  return (
    <Modal
      variant="dialog"
      title="🎯 Zleć wieloetapowy cel"
      onClose={() => {
        stop();
        onClose();
      }}
      foot={
        <div style={{ display: "flex", gap: 8, width: "100%", justifyContent: "flex-end" }}>
          {busy && (
            <button type="button" className="btn danger" style={{ width: "auto", marginTop: 0 }} onClick={stop}>
              ⏹ Zatrzymaj
            </button>
          )}
          <button
            type="button"
            className="btn"
            style={{ width: "auto", marginTop: 0 }}
            onClick={() => {
              stop();
              onClose();
            }}
          >
            Zamknij
          </button>
        </div>
      }
    >
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        JARVIS rozbije cel na konkretne kroki z zależnościami, wykona je po kolei na realnych narzędziach, w razie
        potrzeby uruchomi <b>auto-korektę</b> i przygotuje zweryfikowany raport końcowy.
      </p>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <button
          type="button"
          className={`chip ${allowTools ? "on" : ""}`}
          disabled={busy}
          onClick={() => setAllowTools(true)}
        >
          ⚙ Pełne wykonanie z narzędziami (PC / WWW / ImPULS)
        </button>
        <button
          type="button"
          className={`chip ${!allowTools ? "on" : ""}`}
          disabled={busy}
          onClick={() => setAllowTools(false)}
        >
          📝 Tylko analiza i planowanie
        </button>
      </div>

      <div className="field">
        <textarea
          className="ta"
          style={{ minHeight: 82 }}
          value={goal}
          placeholder="np. Najpierw sprawdź dokumenty w ~/MojeDane, potem porównaj z zadaniami i ułóż plan na dziś"
          onChange={(e) => setGoal(e.target.value)}
          disabled={busy}
        />
      </div>

      {!runSnap && !busy && (
        <div className="chips" style={{ flexWrap: "wrap", marginBottom: 10 }}>
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="chip" onClick={() => void run(ex)}>
              {ex.slice(0, 44)}…
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        className="btn primary"
        style={{ width: "100%" }}
        disabled={busy || !goal.trim()}
        onClick={() => void run()}
      >
        {busy ? "⏳ Planuję, wykonuję i weryfikuję…" : "⚡ Uruchom wieloetapowo"}
      </button>

      {runSnap && (
        <div style={{ marginTop: 12 }}>
          <MultiStepCard run={runSnap} defaultExpanded />
        </div>
      )}

      {err && <p className="notice">⚠ {err}</p>}

      {runSnap?.finalReport && (
        <div style={{ marginTop: 12 }}>
          <div className="journal-card" style={{ padding: "12px 14px", whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.6 }}>
            {runSnap.finalReport}
          </div>
        </div>
      )}
    </Modal>
  );
}
