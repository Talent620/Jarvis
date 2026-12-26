/**
 * ForgeTaskBoardView — czytelna zakładka „Lista zadań” w Jarvis Forge.
 * Dzieli zadania na kategorie oraz 3 poziomy wykonawców (oszczędność limitów!):
 * - 🟢 Darmowe AI w Forge (0 zł) — proste, bezpieczne 1–2 pliki + test (Worktree + Poczekalnia)
 * - 🔵 Claude Code / Codex — średnie (1-klik uruchomienie z aplikacji w Worktree)
 * - 🟣 Antigravity — złożone / architektoniczne (1-klik kopia polecenia lub Brief ~500 tokenów)
 * 100% ES2019 safe (Chrome 79 / S9). Zero-Blur CSS.
 */
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Terminal,
  ArrowUp,
} from "lucide-react";
import {
  createForgeBacklogTask,
  getForgeBacklog,
  getForgeBacklogBrief,
  runForgeBacklogAction,
  type ForgeBacklogSnapshot,
  type ForgeBacklogTask,
  type ForgeTaskTier,
} from "../../lib/forgeClient";
import { formatForgeMissionDisplay } from "../../lib/forgeMissionDisplay";

const TIER_META: Record<ForgeTaskTier, { badge: string; short: string; color: string; bg: string; border: string }> = {
  free_auto: {
    badge: "🟢 Darmowe AI (0 zł)",
    short: "0 zł",
    color: "#86efac",
    bg: "rgba(34,197,94,0.14)",
    border: "rgba(34,197,94,0.38)",
  },
  cli_agent: {
    badge: "🔵 Claude / Codex",
    short: "CLI",
    color: "#93c5fd",
    bg: "rgba(59,130,246,0.14)",
    border: "rgba(59,130,246,0.38)",
  },
  antigravity: {
    badge: "🟣 Antigravity",
    short: "AGY",
    color: "#d8b4fe",
    bg: "rgba(168,85,247,0.14)",
    border: "rgba(168,85,247,0.38)",
  },
};

const STATUS_LABEL_PL: Record<string, string> = {
  PENDING: "Do zrobienia",
  RUNNING: "W toku",
  WAITING_QUOTA: "Czeka na limit",
  READY_TO_APPLY: "Poczekalnia",
  COMPLETED: "Zrobione",
  SKIPPED_SAFE: "Pominięte",
};

function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
  }
  return Promise.resolve(false);
}

export default function ForgeTaskBoardView({
  connected,
  autoEnabled,
  onToggleAuto,
  onNotify,
}: {
  connected: boolean;
  autoEnabled: boolean;
  onToggleAuto: (enabled: boolean) => void;
  onNotify?: (msg: string, sev?: "info" | "ok" | "warn" | "error") => void;
}) {
  const [snap, setSnap] = useState<ForgeBacklogSnapshot | null>(null);
  const [category, setCategory] = useState<string>("all");
  const [tier, setTier] = useState<string>("all");
  const [status, setStatus] = useState<string>("OPEN");
  const [search, setSearch] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<string>("");
  const [showAdd, setShowAdd] = useState<boolean>(false);
  const [lastCliLog, setLastCliLog] = useState<{ taskId: string; harness: string; ok: boolean; text: string } | null>(null);
  const [notice, setNotice] = useState<string>("");

  // Pola formularza nowego zadania
  const [newTitle, setNewTitle] = useState<string>("");
  const [newPrompt, setNewPrompt] = useState<string>("");
  const [newCat, setNewCat] = useState<string>("custom");
  const [newTier, setNewTier] = useState<ForgeTaskTier>("free_auto");
  const [newFiles, setNewFiles] = useState<string>("");
  const [newTest, setNewTest] = useState<string>("");
  const [newTop, setNewTop] = useState<boolean>(true);

  const notify = useCallback(
    (msg: string, sev: "info" | "ok" | "warn" | "error" = "ok") => {
      setNotice(msg);
      if (onNotify) onNotify(msg, sev);
    },
    [onNotify],
  );

  const loadBoard = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    try {
      const data = await getForgeBacklog({ category, tier, status, q: search.trim() });
      if (data && data.ok) setSnap(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Nie udało się pobrać listy zadań.", "error");
    } finally {
      setLoading(false);
    }
  }, [connected, category, tier, status, search, notify]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const handleCopyAntigravity = async () => {
    const cmd = (snap && snap.antigravityPromptPl) || "Zajmij się kolejką w moim aktualnym Jarvisie";
    const ok = await copyTextSafe(cmd);
    notify(
      ok
        ? `Skopiowano polecenie dla Antigravity: „${cmd}”`
        : `Wpisz w Antigravity: „${cmd}”`,
      ok ? "ok" : "info",
    );
  };

  const handleCopyBrief = async (task: ForgeBacklogTask, agent?: string) => {
    setBusyId(task.id);
    try {
      const res = await getForgeBacklogBrief(task.id, agent || task.assignedAgent);
      if (!res.ok || !res.brief) {
        notify(res.error || "Nie udało się wygenerować briefu.", "error");
        return;
      }
      const ok = await copyTextSafe(res.brief);
      notify(
        ok
          ? `Skopiowano kompaktowy Task Brief (~500 tokenów) dla „${task.displayTitle}”.`
          : "Brief gotowy — przeglądarka zablokowała schowek.",
        ok ? "ok" : "warn",
      );
    } finally {
      setBusyId("");
    }
  };

  const handleAction = async (
    task: ForgeBacklogTask,
    action: "complete" | "reset" | "promote_top" | "set_tier" | "run_now_free" | "dispatch_cli",
    extra: { tier?: ForgeTaskTier; harnessId?: string } = {},
  ) => {
    setBusyId(task.id);
    try {
      const res = await runForgeBacklogAction({
        taskId: task.id,
        action,
        tier: extra.tier,
        harnessId: extra.harnessId,
      });
      if (action === "dispatch_cli") {
        const harness = extra.harnessId || "claude_code";
        const secs = res.durationMs ? `${Math.round(res.durationMs / 1000)} s` : "";
        const txt = res.ok
          ? `Zakończono ${harness}${secs ? ` (${secs})` : ""}. Sprawdź wynik w izolowanym worktree (Zmiany i Diff).`
          : `Błąd ${harness}: ${res.result?.error || res.error || "niepowodzenie"}`;
        setLastCliLog({ taskId: task.id, harness, ok: Boolean(res.ok), text: txt });
        notify(txt, res.ok ? "ok" : "warn");
      } else if (res.ok) {
        notify(
          action === "complete"
            ? `Oznaczono jako zrobione: „${task.displayTitle}”.`
            : action === "reset"
              ? `Przywrócono do zrobienia: „${task.displayTitle}”.`
              : action === "promote_top"
                ? `Przeniesiono na samą górę kolejki: „${task.displayTitle}”.`
                : action === "run_now_free"
                  ? `Uruchomiono bezpiecznie za 0 zł: „${task.displayTitle}”.`
                  : `Zmieniono wykonawcę dla „${task.displayTitle}”.`,
          "ok",
        );
      } else {
        notify(res.error || "Operacja nie powiodła się.", "warn");
      }
      await loadBoard();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Błąd połączenia z Forge (:3220).", "error");
    } finally {
      setBusyId("");
    }
  };

  const handleCreate = async () => {
    const title = newTitle.trim();
    if (!title) {
      notify("Wpisz krótki tytuł zadania.", "warn");
      return;
    }
    setBusyId("create");
    try {
      const files = newFiles.split(/[,\n;]+/).map((s) => s.trim()).filter(Boolean);
      const res = await createForgeBacklogTask({
        title,
        prompt: newPrompt.trim() || title,
        category: newCat,
        tier: newTier,
        targetFiles: files,
        verifyTestFile: newTest.trim(),
        priorityFront: newTop,
      });
      if (!res.ok) {
        notify(res.error || "Nie udało się dodać zadania.", "error");
        return;
      }
      setNewTitle("");
      setNewPrompt("");
      setNewFiles("");
      setNewTest("");
      setShowAdd(false);
      notify(`Dodano zadanie: „${title}”.`, "ok");
      await loadBoard();
    } finally {
      setBusyId("");
    }
  };

  const categories = snap?.categories || [
    { id: "all", labelPl: "Wszystkie" },
    { id: "crm", labelPl: "CRM i Klienci" },
    { id: "voice", labelPl: "Głos i Live" },
    { id: "brain", labelPl: "Mózg i Odporność" },
    { id: "memory", labelPl: "Pamięć i Wiedza" },
    { id: "ui", labelPl: "Interfejs i UX" },
    { id: "security", labelPl: "Bezpieczeństwo" },
    { id: "forge", labelPl: "Forge i Narzędzia" },
    { id: "custom", labelPl: "Własne" },
  ];
  const counts = snap?.counts;
  const tasks = snap?.tasks || [];

  return (
    <div style={{ display: "grid", gap: 12 }} data-testid="forge-task-board">
      {/* Górny pasek kontroli */}
      <section
        style={{
          padding: "12px 14px",
          borderRadius: 12,
          border: "1px solid var(--smw-border, rgba(148,163,184,0.22))",
          background: "var(--smw-panel, rgba(15,23,42,0.75))",
          display: "grid",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", opacity: 0.72, textTransform: "uppercase" }}>
              CENTRUM ZADAŃ · OSZCZĘDNOŚĆ LIMITÓW · 1 AKTUALNY JARVIS
            </div>
            <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800 }}>Lista zadań Jarvisa</h2>
            <div style={{ fontSize: 12, opacity: 0.78, marginTop: 2 }}>
              Aktualne repo: <code>{snap?.canonicalRepoPath || "/home/qw/Jarvis-latest"}</code> · Darmowe modele robią tylko bezpieczne zadania (Worktree + Poczekalnia).
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button
              type="button"
              className="fmf-btn is-primary"
              onClick={() => setShowAdd((v) => !v)}
              data-testid="backlog-add-toggle"
            >
              <Plus size={14} /> Dodaj zadanie
            </button>
            <button
              type="button"
              className="fmf-btn"
              onClick={() => void handleCopyAntigravity()}
              data-testid="backlog-copy-antigravity"
              title="Kopiuj gotowe polecenie do wklejenia w Antigravity"
            >
              <Copy size={14} /> Kopiuj polecenie dla Antigravity
            </button>
            <button
              type="button"
              className={`fmf-btn${autoEnabled ? "" : " is-ok"}`}
              onClick={() => onToggleAuto(!autoEnabled)}
              data-testid="backlog-toggle-free-auto"
            >
              {autoEnabled ? <Pause size={14} /> : <Play size={14} />}
              {autoEnabled ? "Wstrzymaj 0 zł" : "Start 0 zł (proste)"}
            </button>
            <button
              type="button"
              className="fmf-btn"
              onClick={() => void loadBoard()}
              disabled={loading || !connected}
              title="Odśwież listę zadań"
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        {/* Statystyki na żywo */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 6 }}>
          <div style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid rgba(148,163,184,0.2)", background: "rgba(30,41,59,0.45)" }}>
            <div style={{ fontSize: 11, opacity: 0.72 }}>Do zrobienia</div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{counts ? counts.open : "—"}</div>
          </div>
          <div style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid rgba(34,197,94,0.35)", background: "rgba(34,197,94,0.08)" }}>
            <div style={{ fontSize: 11, color: "#86efac" }}>🟢 Darmowe AI (0 zł)</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#bbf7d0" }}>{counts ? counts.byTier.free_auto : "—"}</div>
          </div>
          <div style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid rgba(59,130,246,0.35)", background: "rgba(59,130,246,0.08)" }}>
            <div style={{ fontSize: 11, color: "#93c5fd" }}>🔵 Claude / Codex</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#bfdbfe" }}>{counts ? counts.byTier.cli_agent : "—"}</div>
          </div>
          <div style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid rgba(168,85,247,0.35)", background: "rgba(168,85,247,0.08)" }}>
            <div style={{ fontSize: 11, color: "#d8b4fe" }}>🟣 Antigravity</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#e9d5ff" }}>{counts ? counts.byTier.antigravity : "—"}</div>
          </div>
          <div style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid rgba(250,204,21,0.3)", background: "rgba(250,204,21,0.07)" }}>
            <div style={{ fontSize: 11, color: "#fde68a" }}>Poczekalnia</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#fef08a" }}>{counts ? (counts.byStatus.READY_TO_APPLY || 0) : "—"}</div>
          </div>
          <div style={{ padding: "7px 10px", borderRadius: 9, border: "1px solid rgba(148,163,184,0.2)", background: "rgba(30,41,59,0.45)" }}>
            <div style={{ fontSize: 11, opacity: 0.72 }}>Zrobione</div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{counts ? (counts.byStatus.COMPLETED || 0) : "—"}</div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            style={{
              padding: "6px 10px",
              borderRadius: 8,
              fontSize: 12,
              background: "rgba(56,189,248,0.12)",
              border: "1px solid rgba(56,189,248,0.3)",
            }}
          >
            {notice}
          </div>
        )}

        {/* Formularz dodawania zadania */}
        {showAdd && (
          <div
            style={{
              display: "grid",
              gap: 8,
              padding: 12,
              borderRadius: 10,
              border: "1px solid rgba(56,189,248,0.35)",
              background: "rgba(15,23,42,0.92)",
            }}
            data-testid="backlog-add-form"
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
              <label style={{ display: "grid", gap: 3, fontSize: 12 }}>
                Tytuł zadania
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="np. Lepszy komunikat błędu dla CRM"
                  style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#e2e8f0" }}
                />
              </label>
              <label style={{ display: "grid", gap: 3, fontSize: 12 }}>
                Kategoria
                <select
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value)}
                  style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#e2e8f0" }}
                >
                  {categories.filter((c) => c.id !== "all").map((c) => (
                    <option key={c.id} value={c.id}>{c.labelPl}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: "grid", gap: 3, fontSize: 12 }}>
                Kto ma wykonać (oszczędność limitów)
                <select
                  value={newTier}
                  onChange={(e) => setNewTier(e.target.value as ForgeTaskTier)}
                  style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#e2e8f0" }}
                >
                  <option value="free_auto">🟢 Proste · Darmowe AI w Forge (0 zł)</option>
                  <option value="cli_agent">🔵 Średnie · Claude Code / Codex</option>
                  <option value="antigravity">🟣 Złożone · Antigravity</option>
                </select>
              </label>
            </div>
            <label style={{ display: "grid", gap: 3, fontSize: 12 }}>
              Opis i cel (co dokładnie ma być zrobione)
              <textarea
                rows={2}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Krótki opis dla modelu lub agenta..."
                style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#e2e8f0", resize: "vertical" }}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
              <label style={{ display: "grid", gap: 3, fontSize: 12 }}>
                Pliki docelowe (po przecinku, opcjonalnie)
                <input
                  value={newFiles}
                  onChange={(e) => setNewFiles(e.target.value)}
                  placeholder="np. src/lib/errorDoctor.ts"
                  style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#e2e8f0" }}
                />
              </label>
              <label style={{ display: "grid", gap: 3, fontSize: 12 }}>
                Plik testu (opcjonalnie, dla 0 zł zalecany)
                <input
                  value={newTest}
                  onChange={(e) => setNewTest(e.target.value)}
                  placeholder="np. tests/jarvisHyperWisdomAndErrorDoctor.test.ts"
                  style={{ padding: "7px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "#0f172a", color: "#e2e8f0" }}
                />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <input type="checkbox" checked={newTop} onChange={(e) => setNewTop(e.target.checked)} />
                Wrzuć na samą górę kolejki (priorytet)
              </label>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="fmf-btn" onClick={() => setShowAdd(false)}>Anuluj</button>
                <button type="button" className="fmf-btn is-primary" disabled={busyId === "create"} onClick={() => void handleCreate()}>
                  <Check size={14} /> Zapisz w kolejce
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Zakładki kategorii */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }} role="tablist" aria-label="Kategorie zadań">
        {categories.map((cat) => {
          const active = category === cat.id;
          const cnt = counts?.byCategory?.[cat.id] ?? 0;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(cat.id)}
              data-testid={`backlog-cat-${cat.id}`}
              style={{
                padding: "5px 10px",
                borderRadius: 999,
                border: active ? "1px solid rgba(56,189,248,0.65)" : "1px solid rgba(148,163,184,0.22)",
                background: active ? "rgba(56,189,248,0.18)" : "rgba(15,23,42,0.6)",
                color: active ? "#e0f2fe" : "#cbd5e1",
                fontSize: 12,
                fontWeight: active ? 700 : 500,
                cursor: "pointer",
              }}
            >
              {cat.labelPl} <span style={{ opacity: 0.72, marginLeft: 3 }}>{cnt}</span>
            </button>
          );
        })}
      </div>

      {/* Filtry wykonawcy, statusu i wyszukiwarka */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {[
            { id: "all", label: "Wszyscy" },
            { id: "free_auto", label: "🟢 Darmowe AI (0 zł)" },
            { id: "cli_agent", label: "🔵 Claude / Codex" },
            { id: "antigravity", label: "🟣 Antigravity" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTier(t.id)}
              data-testid={`backlog-tier-${t.id}`}
              style={{
                padding: "4px 9px",
                borderRadius: 8,
                border: tier === t.id ? "1px solid rgba(56,189,248,0.6)" : "1px solid rgba(148,163,184,0.22)",
                background: tier === t.id ? "rgba(30,41,59,0.95)" : "rgba(15,23,42,0.45)",
                color: "#e2e8f0",
                fontSize: 11.5,
                cursor: "pointer",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filtr statusu zadań"
            style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.26)", background: "#0f172a", color: "#e2e8f0", fontSize: 12 }}
          >
            <option value="OPEN">Do zrobienia / W toku</option>
            <option value="READY_TO_APPLY">Poczekalnia (do zatwierdzenia)</option>
            <option value="COMPLETED">Zrobione</option>
            <option value="SKIPPED_SAFE">Pominięte</option>
            <option value="ALL">Wszystkie statusy</option>
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj zadania lub pliku..."
            aria-label="Szukaj w liście zadań"
            style={{ padding: "5px 9px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.26)", background: "#0f172a", color: "#e2e8f0", fontSize: 12, minWidth: 180 }}
          />
        </div>
      </div>

      {lastCliLog && (
        <div
          style={{
            padding: "8px 12px",
            borderRadius: 10,
            border: lastCliLog.ok ? "1px solid rgba(34,197,94,0.4)" : "1px solid rgba(250,204,21,0.4)",
            background: lastCliLog.ok ? "rgba(34,197,94,0.1)" : "rgba(250,204,21,0.08)",
            fontSize: 12,
          }}
        >
          <strong><Terminal size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />{lastCliLog.harness}:</strong> {lastCliLog.text}
        </div>
      )}

      {/* Lista kart zadań */}
      {!connected ? (
        <div style={{ padding: 16, borderRadius: 10, border: "1px solid rgba(248,113,113,0.3)", fontSize: 13 }}>
          Forge (:3220) nie jest jeszcze połączony. Po połączeniu zobaczysz tutaj całą listę zadań.
        </div>
      ) : tasks.length === 0 ? (
        <div style={{ padding: 18, borderRadius: 10, border: "1px solid rgba(148,163,184,0.2)", textAlign: "center", fontSize: 13, opacity: 0.8 }}>
          Brak zadań dla wybranych filtrów. Zmień kategorię albo kliknij <strong>Dodaj zadanie</strong>.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {tasks.slice(0, 60).map((task) => {
            const tm = TIER_META[task.tier] || TIER_META.cli_agent;
            const md = formatForgeMissionDisplay(task.title || task.prompt);
            const isBusy = busyId === task.id;
            const isDone = task.status === "COMPLETED";
            return (
              <article
                key={task.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid rgba(148,163,184,0.2)",
                  background: "rgba(15,23,42,0.72)",
                  display: "grid",
                  gap: 7,
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ display: "grid", gap: 4, minWidth: 200, flex: "1 1 320px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
                      <span
                        style={{
                          padding: "2px 7px",
                          borderRadius: 999,
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: tm.color,
                          background: tm.bg,
                          border: `1px solid ${tm.border}`,
                        }}
                      >
                        {tm.badge}
                      </span>
                      <span style={{ fontSize: 11, opacity: 0.78, padding: "2px 6px", borderRadius: 6, background: "rgba(148,163,184,0.12)" }}>
                        {task.categoryLabelPl}
                      </span>
                      <span style={{ fontSize: 11, opacity: 0.85, fontWeight: 600 }}>
                        {STATUS_LABEL_PL[task.status] || task.status}
                      </span>
                      {task.claimedBy && (
                        <span style={{ fontSize: 10.5, color: "#fde68a", padding: "2px 6px", borderRadius: 6, background: "rgba(250,204,21,0.14)" }}>
                          🔒 {task.claimedBy}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.35 }}>
                      {task.displayTitle || md.titlePl}
                    </div>
                    {(task.targetFiles.length > 0 || task.verifyTestFile) && (
                      <div style={{ fontSize: 11, opacity: 0.72 }}>
                        {task.targetFiles.length > 0 && <span>Pliki: <code>{task.targetFiles.join(", ")}</code></span>}
                        {task.verifyTestFile && <span style={{ marginLeft: 8 }}>Test: <code>{task.verifyTestFile}</code></span>}
                      </div>
                    )}
                    {task.notebook?.supervisorNotesPl && (
                      <div style={{ fontSize: 11, color: "#bae6fd" }}>{task.notebook.supervisorNotesPl}</div>
                    )}
                  </div>

                  {/* Zmiana poziomu 1-klik */}
                  <select
                    value={task.tier}
                    aria-label={`Wykonawca dla ${task.displayTitle}`}
                    disabled={isBusy}
                    onChange={(e) => void handleAction(task, "set_tier", { tier: e.target.value as ForgeTaskTier })}
                    style={{ padding: "4px 6px", borderRadius: 7, border: "1px solid rgba(148,163,184,0.24)", background: "#0f172a", color: "#e2e8f0", fontSize: 11 }}
                  >
                    <option value="free_auto">🟢 Darmowe AI (0 zł)</option>
                    <option value="cli_agent">🔵 Claude / Codex</option>
                    <option value="antigravity">🟣 Antigravity</option>
                  </select>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
                  {task.safeForFreeAuto && !isDone && (
                    <button
                      type="button"
                      className="fmf-btn is-ok"
                      style={{ minHeight: 28, padding: "3px 9px", fontSize: 11.5 }}
                      disabled={isBusy}
                      onClick={() => void handleAction(task, "run_now_free")}
                    >
                      <Play size={12} /> Zrób (0 zł)
                    </button>
                  )}
                  {!isDone && (
                    <>
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 28, padding: "3px 9px", fontSize: 11.5 }}
                        disabled={isBusy}
                        onClick={() => void handleAction(task, "dispatch_cli", { harnessId: "claude_code" })}
                        title="Uruchom zadanie przez Claude Code w izolowanym Git Worktree"
                      >
                        Claude Code
                      </button>
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 28, padding: "3px 9px", fontSize: 11.5 }}
                        disabled={isBusy}
                        onClick={() => void handleAction(task, "dispatch_cli", { harnessId: "codex" })}
                        title="Uruchom zadanie przez Codex w izolowanym Git Worktree"
                      >
                        Codex
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="fmf-btn"
                    style={{ minHeight: 28, padding: "3px 9px", fontSize: 11.5 }}
                    disabled={isBusy}
                    onClick={() => void handleCopyBrief(task, task.tier === "antigravity" ? "antigravity" : "claude_code")}
                    title="Skopiuj ultrakompaktowy brief (~500 tokenów) z plikami i testem"
                  >
                    <Copy size={12} /> Kopiuj Brief
                  </button>
                  {!isDone && (
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 28, padding: "3px 8px", fontSize: 11.5 }}
                      disabled={isBusy}
                      onClick={() => void handleAction(task, "promote_top")}
                      title="Przenieś na początek kolejki"
                    >
                      <ArrowUp size={12} /> Na górę
                    </button>
                  )}
                  <button
                    type="button"
                    className="fmf-btn"
                    style={{ minHeight: 28, padding: "3px 8px", fontSize: 11.5 }}
                    disabled={isBusy}
                    onClick={() => void handleAction(task, isDone ? "reset" : "complete")}
                  >
                    {isDone ? <><RotateCcw size={12} /> Przywróć</> : <><Check size={12} /> Zrobione</>}
                  </button>
                </div>
              </article>
            );
          })}
          {tasks.length > 60 && (
            <div style={{ fontSize: 12, opacity: 0.72, textAlign: "center" }}>
              Pokazano pierwsze 60 z {tasks.length} zadań. Zawęź filtr kategorii lub wpisz frazę w wyszukiwarce.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
