import { useEffect, useState } from "react";
import { Pause, Play, Square, Trash2 } from "lucide-react";
import {
  cancelAutonomousTask,
  listAutonomousTasks,
  pauseAutonomousTask,
  removeFinishedAutonomousTasks,
  resumeAutonomousTask,
  subscribeAutonomousTasks,
  type AutonomousTaskRecord,
  type AutonomousTaskStatus,
} from "../lib/autonomousTasks";
import MultiStepCard from "./MultiStepCard";

const STATUS_PL: Record<AutonomousTaskStatus, { label: string; tone: string }> = {
  CREATED: { label: "Utworzone", tone: "muted" },
  PLANNING: { label: "Planowanie", tone: "accent" },
  READY: { label: "Gotowe", tone: "accent" },
  RUNNING: { label: "W toku", tone: "accent" },
  WAITING: { label: "Oczekuje", tone: "warn" },
  PAUSED: { label: "Wstrzymane", tone: "warn" },
  BLOCKED: { label: "Zablokowane", tone: "danger" },
  RETRYING: { label: "Auto-korekta", tone: "warn" },
  VERIFYING: { label: "Weryfikacja", tone: "accent" },
  COMPLETED: { label: "Ukończone", tone: "ok" },
  FAILED: { label: "Częściowe / Błąd", tone: "danger" },
  CANCELLED: { label: "Anulowane", tone: "muted" },
  ROLLED_BACK: { label: "Wycofane", tone: "muted" },
};

export default function AutonomousTasksSection() {
  const [tasks, setTasks] = useState<AutonomousTaskRecord[]>(() => listAutonomousTasks());
  const [amendDrafts, setAmendDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setTasks(listAutonomousTasks());
    return subscribeAutonomousTasks(setTasks);
  }, []);

  if (tasks.length === 0) {
    return (
      <div className="autonomy-sub-section" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
        <div className="autonomy-sub-head">
          <b>⚡ Wieloetapowe zadania w tle (0)</b>
        </div>
        <p className="muted" style={{ fontSize: 12, lineHeight: 1.5, margin: "6px 0 0" }}>
          Brak zadań w kolejce P4. Wpisz w czacie np. <code>plan: audyt projektu</code> lub <code>zadanie w tle: ...</code>, aby uruchomić nieblokujące wykonanie krok po kroku z możliwością pauzy i wznowienia.
        </p>
      </div>
    );
  }

  const hasFinished = tasks.some(
    (t) => t.status === "COMPLETED" || t.status === "FAILED" || t.status === "CANCELLED" || t.status === "ROLLED_BACK",
  );

  return (
    <div className="autonomy-sub-section" style={{ marginTop: 0, paddingTop: 0, borderTop: 0, marginBottom: 14 }}>
      <div className="autonomy-sub-head" style={{ justifyContent: "space-between" }}>
        <b>⚡ Wieloetapowe zadania w tle ({tasks.length})</b>
        {hasFinished && (
          <button
            type="button"
            className="chip"
            style={{ fontSize: 11, padding: "2px 8px" }}
            onClick={() => {
              removeFinishedAutonomousTasks();
              setTasks(listAutonomousTasks());
            }}
          >
            <Trash2 size={11} /> Usuń zakończone
          </button>
        )}
      </div>

      {tasks.map((t) => {
        const meta = STATUS_PL[t.status] || { label: t.status, tone: "muted" };
        const isActive =
          t.status === "CREATED" ||
          t.status === "PLANNING" ||
          t.status === "READY" ||
          t.status === "RUNNING" ||
          t.status === "RETRYING" ||
          t.status === "VERIFYING" ||
          t.status === "WAITING";

        return (
          <div key={t.id} className="autonomy-goal-card">
            <div className="autonomy-goal-top">
              <div className="autonomy-goal-title">
                <b>{t.goal}</b>
                <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                  Kanał: {t.origin} · Checkpointy: {t.checkpoints} · Narzędzia: {t.toolCalls}
                  {t.resumedCount > 0 ? ` · Wznawiane: ${t.resumedCount}×` : ""}
                  {t.interruptedByRestart ? " · ⚠ Przerwane restartem" : ""}
                </div>
              </div>
              <span className={`epistemic-badge tone-${meta.tone}`}>{meta.label}</span>
            </div>

            {t.run && <MultiStepCard run={t.run} />}

            {t.status === "PAUSED" && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  value={amendDrafts[t.id] || ""}
                  onChange={(e) => setAmendDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                  placeholder="Opcjonalna poprawka do planu przed wznowieniem…"
                  style={{
                    flex: "1 1 200px",
                    minHeight: 34,
                    padding: "4px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "var(--bg-2)",
                    color: "var(--text)",
                    fontSize: 12,
                  }}
                />
                <button
                  type="button"
                  className="chip on"
                  onClick={() => {
                    const amend = (amendDrafts[t.id] || "").trim();
                    resumeAutonomousTask(t.id, { amendment: amend || undefined });
                    setAmendDrafts((prev) => ({ ...prev, [t.id]: "" }));
                  }}
                >
                  <Play size={12} /> Wznów
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => cancelAutonomousTask(t.id)}
                >
                  <Square size={12} /> Anuluj
                </button>
              </div>
            )}

            {isActive && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="chip"
                  onClick={() => pauseAutonomousTask(t.id)}
                >
                  <Pause size={12} /> Wstrzymaj (checkpoint)
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => cancelAutonomousTask(t.id)}
                >
                  <Square size={12} /> Anuluj
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
