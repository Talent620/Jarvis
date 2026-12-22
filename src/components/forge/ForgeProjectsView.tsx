/**
 * ForgeProjectsView — Przejrzysta zakładka „Projekty” z autonomiczną checklistą
 * i trwałym notatnikiem potwierdzeń Agenta Kontrolującego (Nadzorcy).
 * 100% ES2019 safe. Zero-Blur CSS.
 */
import { useState } from "react";
import type {
  ForgeEntityNotebook,
  ForgeProjectCard,
  ForgeProjectChecklistKind,
  ForgeProjectsSnapshot,
  ForgeProjectWorkingStatus,
  ForgeSaveNotebookPayload,
} from "../../lib/forgeClient";

const STATUS_META: Record<ForgeProjectWorkingStatus, { label: string; cls: string }> = {
  WORKS_VERIFIED: { label: "🟢 DZIAŁA — POTWIERDZONE", cls: "is-green-verified" },
  PARTIAL_WORKS: { label: "🌿 DZIAŁA CZĘŚCIOWO", cls: "is-green-growing" },
  IN_BUILD: { label: "🟡 W BUDOWIE", cls: "is-warn" },
  ISSUE_DETECTED: { label: "🔴 WYMAGA POPRAWKI", cls: "is-danger" },
};

function tierBadgeClass(tier?: string, fallback?: string): string {
  if (tier === "VERIFIED_TEST_GREEN") return "is-green-verified";
  if (tier === "LIVE_BUILT_GREEN" || tier === "BUILT_IN_CODE_GREEN") return "is-green-built";
  if (tier === "GROWING_GREEN") return "is-green-growing";
  if (tier === "IN_PROGRESS_CYAN" || tier === "WORKING_CYAN") return "is-cyan";
  if (tier === "PENDING_AMBER") return "is-warn";
  if (tier === "PENDING_SLATE") return "is-slate";
  if (tier === "ISSUE_RED" || tier === "NEEDS_FIX_RED") return "is-danger";
  return fallback || "is-slate";
}

const KIND_LABEL: Record<ForgeProjectChecklistKind, string> = {
  module: "MODUŁ",
  wish: "ŻYCZENIE",
  prompt: "PROMPT",
  test_contract: "TEST",
};

type ProjectFilter = "all" | "active" | "verified" | "custom";

export interface ForgeProjectsViewProps {
  connected: boolean;
  snapshot: ForgeProjectsSnapshot | null;
  busy: boolean;
  verifyingId: string;
  onRefresh: () => void;
  onVerifyProject: (projectId: string | null) => void;
  onCreateProject: (payload: {
    title: string;
    descriptionPl: string;
    checklistItems?: string[];
    autoEnqueue: boolean;
  }) => Promise<boolean>;
  onAddChecklistItem: (payload: {
    projectId: string;
    titlePl: string;
    kind: ForgeProjectChecklistKind;
    autoEnqueue: boolean;
  }) => Promise<boolean>;
  onEnqueueSinglePrompt: (promptText: string, titlePl: string, verifyTestFile?: string) => void;
  onSaveNotebook?: (payload: ForgeSaveNotebookPayload) => Promise<boolean>;
}

function formatShortTime(iso?: string | null): string {
  if (!iso) return "jeszcze nie";
  try {
    return new Date(iso).toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

export default function ForgeProjectsView({
  connected,
  snapshot,
  busy,
  verifyingId,
  onRefresh,
  onVerifyProject,
  onCreateProject,
  onAddChecklistItem,
  onEnqueueSinglePrompt,
  onSaveNotebook,
}: ForgeProjectsViewProps) {
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newItemsText, setNewItemsText] = useState("");
  const [newAutoEnqueue, setNewAutoEnqueue] = useState(true);
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  const [itemKinds, setItemKinds] = useState<Record<string, ForgeProjectChecklistKind>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [openNotebookKey, setOpenNotebookKey] = useState<string>("");
  const [nbDraft, setNbDraft] = useState<{
    whatPl: string;
    whereFilesText: string;
    whereSymbolsText: string;
    howItWorksPl: string;
    doNotRebuildPl: string;
    userNotesPl: string;
  }>({
    whatPl: "",
    whereFilesText: "",
    whereSymbolsText: "",
    howItWorksPl: "",
    doNotRebuildPl: "",
    userNotesPl: "",
  });

  const openNotebookEditor = (key: string, nb?: ForgeEntityNotebook) => {
    if (openNotebookKey === key) {
      setOpenNotebookKey("");
      return;
    }
    setOpenNotebookKey(key);
    setNbDraft({
      whatPl: nb?.whatPl || "",
      whereFilesText: Array.isArray(nb?.whereFiles) ? nb.whereFiles.join(", ") : "",
      whereSymbolsText: Array.isArray(nb?.whereSymbols) ? nb.whereSymbols.join(", ") : "",
      howItWorksPl: nb?.howItWorksPl || "",
      doNotRebuildPl: nb?.doNotRebuildPl || "",
      userNotesPl: nb?.userNotesPl || "",
    });
  };

  const handleSaveNb = async (projectId: string, itemId?: string | null) => {
    if (!onSaveNotebook) return;
    const ok = await onSaveNotebook({
      projectId,
      itemId: itemId || null,
      whatPl: nbDraft.whatPl,
      whereFiles: nbDraft.whereFilesText,
      whereSymbols: nbDraft.whereSymbolsText,
      howItWorksPl: nbDraft.howItWorksPl,
      doNotRebuildPl: nbDraft.doNotRebuildPl,
      userNotesPl: nbDraft.userNotesPl,
    });
    if (ok) {
      setOpenNotebookKey("");
    }
  };

  const projects = snapshot?.projects || [];
  const summary = snapshot?.summary || {
    totalProjects: projects.length,
    verifiedWorkingProjects: 0,
    totalChecklistItems: 0,
    completedChecklistItems: 0,
    partialChecklistItems: 0,
    overallPct: 0,
  };

  const filtered = projects.filter((p) => {
    if (filter === "verified") return p.workingStatus === "WORKS_VERIFIED";
    if (filter === "active") return p.workingStatus === "PARTIAL_WORKS" || p.workingStatus === "IN_BUILD" || p.workingStatus === "ISSUE_DETECTED";
    if (filter === "custom") return Boolean(p.custom);
    return true;
  });

  const handleSubmitNew = async () => {
    const t = newTitle.trim();
    const d = newDesc.trim();
    if (!t || !d) return;
    const lines = newItemsText
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
      .filter((l) => l.length >= 3);
    const ok = await onCreateProject({
      title: t,
      descriptionPl: d,
      checklistItems: lines.length > 0 ? lines : undefined,
      autoEnqueue: newAutoEnqueue,
    });
    if (ok) {
      setNewTitle("");
      setNewDesc("");
      setNewItemsText("");
      setShowNewForm(false);
    }
  };

  const handleSubmitItem = async (project: ForgeProjectCard) => {
    const txt = String(itemDrafts[project.id] || "").trim();
    if (!txt) return;
    const kind = itemKinds[project.id] || "wish";
    const ok = await onAddChecklistItem({
      projectId: project.id,
      titlePl: txt,
      kind,
      autoEnqueue: true,
    });
    if (ok) {
      setItemDrafts((prev) => ({ ...prev, [project.id]: "" }));
    }
  };

  return (
    <div className="fmf-projects-wrap" data-testid="forge-projects-view">
      <section className="fmf-section-card" aria-label="Podsumowanie projektów">
        <div className="fmf-section-head">
          <div>
            <div className="fmf-section-kicker">PROJEKTY I AUTONOMICZNA CHECKLISTA · AGENT KONTROLUJĄCY</div>
            <div className="fmf-section-title">📋 Każdy projekt osobno — co zrobione, czy działa i co jeszcze do zrobienia</div>
            <p className="fmf-section-lead">
              Checklista odhacza się sama (również częściowo w %) na podstawie rzeczywistego kodu, commitów Git i ukończonych zadań z kolejki 24/7.
              Agent Kontrolujący trwale zapisuje wcześniej potwierdzone fakty i może samodzielnie potwierdzić każdy projekt testem.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="fmf-btn fmf-btn-primary"
              style={{ minHeight: 40 }}
              disabled={busy || !connected || verifyingId !== ""}
              onClick={() => onVerifyProject(null)}
              data-testid="forge-projects-verify-all-btn"
            >
              {verifyingId === "__all__" ? "Sprawdzam projekty…" : "🛡 Agent Kontrolujący: Potwierdź wszystko"}
            </button>
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 40 }}
              onClick={() => setShowNewForm((v) => !v)}
              data-testid="forge-projects-add-btn"
            >
              {showNewForm ? "Ukryj formularz" : "➕ Nowy projekt / życzenie"}
            </button>
            <button
              type="button"
              className="fmf-btn"
              style={{ minHeight: 40 }}
              disabled={busy}
              onClick={onRefresh}
            >
              ↻ Odśwież
            </button>
          </div>
        </div>

        <div className="fmf-projects-summary-bar ots-tabular">
          <span className="fmf-badge is-green-verified">Łączny postęp: {summary.overallPct}%</span>
          <span className="fmf-badge is-green-built">Odhaczone: {summary.completedChecklistItems}/{summary.totalChecklistItems}</span>
          <span className="fmf-badge is-green-growing">Częściowo: {summary.partialChecklistItems}</span>
          <span className="fmf-badge is-green-shield">🛡 Ochrona „Nie buduj 2×” aktywna</span>
          <span className="fmf-badge is-cyan">Ostatni odbiór Nadzorcy: {formatShortTime(snapshot?.lastControlledReviewAt)}</span>
        </div>

        <div className="fmf-status-legend" aria-label="Legenda poziomów statusów zielonych">
          <span className="fmf-badge is-green-verified">🟢 Potwierdzone testem</span>
          <span className="fmf-badge is-green-built">🟩 W kodzie · aktywne</span>
          <span className="fmf-badge is-green-growing">🌿 Rdzeń działa · w rozwoju</span>
          <span className="fmf-badge is-cyan">🔵 W toku</span>
          <span className="fmf-badge is-warn">🟡 Oczekuje</span>
          <span className="fmf-badge is-danger">🔴 Do poprawy</span>
        </div>

        <div className="fmf-projects-filter-row" role="tablist" aria-label="Filtr projektów">
          {([
            ["all", `Wszystkie (${projects.length})`],
            ["active", "W trakcie"],
            ["verified", "Działa potwierdzone"],
            ["custom", "Własne życzenia"],
          ] as Array<[ProjectFilter, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={`fmf-btn${filter === id ? " is-active-autonomy" : ""}`}
              style={{ minHeight: 36 }}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {showNewForm && (
        <section className="fmf-section-card fmf-new-project-card" data-testid="forge-new-project-form">
          <div className="fmf-section-kicker">NOWY PROJEKT, ŻYCZENIE LUB PROMPT</div>
          <div className="fmf-section-title">Dodaj projekt — checklista sama się rozpisze i będzie odhaczać</div>
          <div className="fmf-new-project-grid">
            <label className="fmf-field-label">
              Nazwa projektu
              <input
                type="text"
                className="fmf-ollama-input"
                placeholder="Np. Inteligentny asystent wydatków głosowych"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                aria-label="Nazwa nowego projektu"
              />
            </label>
            <label className="fmf-field-label">
              Opis co ma być zrobione
              <textarea
                className="fmf-deck-textarea"
                rows={3}
                placeholder="Opisz dokładnie jaki efekt ma być osiągnięty, jak ma działać i z czym w JARVIS-ie ma się łączyć…"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                aria-label="Opis nowego projektu"
              />
            </label>
            <label className="fmf-field-label">
              Punkty checklisty (opcjonalnie — po 1 w linii; jeśli puste, Forge sam rozbije opis)
              <textarea
                className="fmf-deck-textarea"
                rows={3}
                placeholder={"Parser polskich kwot\nZapis do historii bez sekretów\nTesty jednostkowe Vitest"}
                value={newItemsText}
                onChange={(e) => setNewItemsText(e.target.value)}
                aria-label="Punkty checklisty nowego projektu"
              />
            </label>
            <label className="fmf-check-row">
              <input
                type="checkbox"
                checked={newAutoEnqueue}
                onChange={(e) => setNewAutoEnqueue(e.target.checked)}
              />
              <span>Automatycznie wyślij punkty do kolejki 24/7 (0,00 PLN), aby same się wykonały i odhaczyły</span>
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="fmf-btn fmf-btn-primary"
                style={{ minHeight: 40 }}
                disabled={busy || !connected || !newTitle.trim() || !newDesc.trim()}
                onClick={() => void handleSubmitNew()}
                data-testid="forge-new-project-submit-btn"
              >
                ➕ Utwórz projekt i uruchom śledzenie
              </button>
              <button type="button" className="fmf-btn" style={{ minHeight: 40 }} onClick={() => setShowNewForm(false)}>
                Anuluj
              </button>
            </div>
          </div>
        </section>
      )}

      {filtered.length === 0 ? (
        <section className="fmf-section-card">
          <div className="fmf-xray-empty">
            {connected
              ? "Brak projektów w tym filtrze. Zmień filtr lub kliknij „Nowy projekt / życzenie”."
              : "Łączę z serwerem Forge (:3220)… Po połączeniu zobaczysz tutaj wszystkie projekty, checklisty i notatki Agenta Kontrolującego."}
          </div>
        </section>
      ) : (
        <div className="fmf-projects-grid">
          {filtered.map((project) => {
            const stMeta = STATUS_META[project.workingStatus] || STATUS_META.IN_BUILD;
            const doneCount = project.checklist.filter((it) => it.status === "VERIFIED_DONE").length;
            const isVerifyingThis = verifyingId === project.id || verifyingId === "__all__";
            const showAllNotes = Boolean(expandedNotes[project.id]);
            const visibleNotes = showAllNotes ? project.confirmedNotes : project.confirmedNotes.slice(0, 3);

            return (
              <article
                key={project.id}
                className="fmf-section-card fmf-project-card"
                data-testid={`forge-project-card-${project.id}`}
              >
                <div className="fmf-project-header">
                  <div style={{ minWidth: 0, flex: "1 1 280px" }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className={`fmf-badge ${tierBadgeClass(project.statusBadgeTier, stMeta.cls)}`}>
                        {project.statusBadgeLabelPl || stMeta.label}
                      </span>
                      {project.alreadyBuiltGuard && (
                        <span className="fmf-badge is-green-shield">🛡 NIE BUDUJ 2×</span>
                      )}
                      {project.custom && <span className="fmf-badge is-cyan">WŁASNY PROJEKT</span>}
                      <span className="fmf-account-sub ots-tabular">
                        Checklista: {doneCount}/{project.checklist.length} · Aktualizacja: {formatShortTime(project.updatedAt)}
                      </span>
                    </div>
                    <h3 className="fmf-project-title">{project.title}</h3>
                  </div>

                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <div className="fmf-project-pct ots-tabular">{project.overallProgressPct}%</div>
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 38 }}
                      disabled={busy || !connected || verifyingId !== ""}
                      onClick={() => onVerifyProject(project.id)}
                      data-testid={`forge-project-verify-${project.id}`}
                    >
                      {isVerifyingThis ? "Potwierdzam…" : "🔍 Potwierdź testem"}
                    </button>
                  </div>
                </div>

                <div
                  className="fmf-nonstop-progress"
                  role="progressbar"
                  aria-valuenow={project.overallProgressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Postęp projektu ${project.title}`}
                >
                  <div
                    className="fmf-nonstop-progress-fill"
                    style={{ width: `${Math.max(2, Math.min(100, project.overallProgressPct))}%` }}
                  />
                </div>

                <div className="fmf-project-goal-box">
                  <span className="fmf-status-label">📋 CO MA BYĆ ZROBIONE (CEL PROJEKTU)</span>
                  <p>{project.descriptionPl}</p>
                </div>

                <div className="fmf-project-triad">
                  <div className="fmf-triad-box is-done">
                    <div className="fmf-status-label">✅ CO JEST ZROBIONE</div>
                    <p>{project.whatIsDonePl}</p>
                  </div>
                  <div className={`fmf-triad-box ${project.lastTestProbeOk === false ? "is-issue" : "is-works"}`}>
                    <div className="fmf-status-label">🩺 CZY DZIAŁA (WERDYKT)</div>
                    <p>{project.doesItWorkPl}</p>
                  </div>
                  <div className="fmf-triad-box is-left">
                    <div className="fmf-status-label">🎯 CO DO ZROBIENIA</div>
                    <p>{project.whatIsLeftPl}</p>
                  </div>
                </div>

                {(() => {
                  const pNbKey = `proj:${project.id}`;
                  const pNb = project.notebook;
                  const isEditingProjNb = openNotebookKey === pNbKey;
                  return (
                    <div className="fmf-notebook-box" data-testid={`forge-project-notebook-${project.id}`}>
                      <div className="fmf-notebook-head">
                        <span className="fmf-status-label">📓 NOTATNIK PROJEKTU — CO · GDZIE · JAK · NIE BUDUJ 2×</span>
                        <button
                          type="button"
                          className="fmf-btn"
                          style={{ minHeight: 30, fontSize: 11.5 }}
                          disabled={!connected || !onSaveNotebook}
                          onClick={() => openNotebookEditor(pNbKey, pNb)}
                        >
                          {isEditingProjNb ? "Zamknij edycję" : "✏ Edytuj notatnik"}
                        </button>
                      </div>
                      <div className="fmf-notebook-lines">
                        <div><strong>Co:</strong> {pNb?.whatPl || project.descriptionPl}</div>
                        {pNb?.whereFiles && pNb.whereFiles.length > 0 && (
                          <div className="fmf-notebook-chips">
                            <strong>Gdzie:</strong>
                            {pNb.whereFiles.slice(0, 6).map((fp) => (
                              <span key={fp} className="fmf-badge is-slate">{fp}</span>
                            ))}
                          </div>
                        )}
                        {pNb?.whereSymbols && pNb.whereSymbols.length > 0 && (
                          <div className="fmf-notebook-chips">
                            <strong>Symbole:</strong>
                            {pNb.whereSymbols.slice(0, 6).map((sym) => (
                              <span key={sym} className="fmf-badge is-cyan">{sym}</span>
                            ))}
                          </div>
                        )}
                        {pNb?.howItWorksPl && <div><strong>Jak działa:</strong> {pNb.howItWorksPl}</div>}
                        {pNb?.doNotRebuildPl && (
                          <div className="fmf-notebook-shield">🛡 <strong>Zakaz budowania 2×:</strong> {pNb.doNotRebuildPl}</div>
                        )}
                        {pNb?.userNotesPl && (
                          <div className="fmf-notebook-user-note">📝 <strong>Twoja notatka (czyta Nadzorca i agent):</strong> {pNb.userNotesPl}</div>
                        )}
                        {pNb?.supervisorNotesPl && (
                          <div className="fmf-checklist-evidence">🤖 <strong>Notatka Nadzorcy:</strong> {pNb.supervisorNotesPl}</div>
                        )}
                      </div>
                      {isEditingProjNb && (
                        <div className="fmf-notebook-edit-grid">
                          <label className="fmf-field-label">
                            Twoje notatki dla Nadzorcy i agentów (co pamiętać, czego nie ruszać)
                            <textarea
                              className="fmf-deck-textarea"
                              rows={2}
                              value={nbDraft.userNotesPl}
                              onChange={(e) => setNbDraft((prev) => ({ ...prev, userNotesPl: e.target.value }))}
                              placeholder="Np. Używaj istniejącego parsera localToolCommands.ts — nie twórz drugiego pliku."
                            />
                          </label>
                          <label className="fmf-field-label">
                            Co to robi (opis)
                            <input
                              type="text"
                              className="fmf-ollama-input"
                              value={nbDraft.whatPl}
                              onChange={(e) => setNbDraft((prev) => ({ ...prev, whatPl: e.target.value }))}
                            />
                          </label>
                          <label className="fmf-field-label">
                            Gdzie w kodzie (pliki po przecinku)
                            <input
                              type="text"
                              className="fmf-ollama-input"
                              value={nbDraft.whereFilesText}
                              onChange={(e) => setNbDraft((prev) => ({ ...prev, whereFilesText: e.target.value }))}
                            />
                          </label>
                          <label className="fmf-field-label">
                            Jak działa / jak przetestować
                            <input
                              type="text"
                              className="fmf-ollama-input"
                              value={nbDraft.howItWorksPl}
                              onChange={(e) => setNbDraft((prev) => ({ ...prev, howItWorksPl: e.target.value }))}
                            />
                          </label>
                          <label className="fmf-field-label">
                            Tarcza anty-duplikacji („Nie buduj 2×”)
                            <input
                              type="text"
                              className="fmf-ollama-input"
                              value={nbDraft.doNotRebuildPl}
                              onChange={(e) => setNbDraft((prev) => ({ ...prev, doNotRebuildPl: e.target.value }))}
                            />
                          </label>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="fmf-btn fmf-btn-primary"
                              style={{ minHeight: 34 }}
                              disabled={busy}
                              onClick={() => void handleSaveNb(project.id, null)}
                            >
                              💾 Zapisz notatnik projektu
                            </button>
                            <button type="button" className="fmf-btn" style={{ minHeight: 34 }} onClick={() => setOpenNotebookKey("")}>
                              Anuluj
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="fmf-project-checklist-wrap" data-testid={`forge-project-checklist-${project.id}`}>
                  <div className="fmf-status-label" style={{ marginBottom: 6 }}>
                    AUTONOMICZNA CHECKLISTA ({doneCount}/{project.checklist.length} odhaczone w 100%)
                  </div>
                  <div className="fmf-checklist-list">
                    {project.checklist.map((item) => {
                      const icon = item.status === "VERIFIED_DONE"
                        ? "✅"
                        : item.status === "IN_PROGRESS_PARTIAL"
                          ? "🌗"
                          : item.status === "NEEDS_FIX"
                            ? "⚠"
                            : "⬜";
                      const badgeCls = tierBadgeClass(
                        item.statusBadgeTier,
                        item.status === "VERIFIED_DONE"
                          ? "is-green-built"
                          : item.status === "IN_PROGRESS_PARTIAL"
                            ? "is-green-growing"
                            : item.status === "NEEDS_FIX"
                              ? "is-danger"
                              : "is-slate",
                      );
                      const iNbKey = `item:${project.id}:${item.id}`;
                      const isEditingItemNb = openNotebookKey === iNbKey;
                      const iFiles = (item.notebook?.whereFiles && item.notebook.whereFiles.length > 0)
                        ? item.notebook.whereFiles
                        : (item.targetFiles || []);

                      return (
                        <div key={item.id} className={`fmf-checklist-row is-${item.status.toLowerCase()}`}>
                          <span className="fmf-checklist-icon" aria-hidden="true">{icon}</span>
                          <div className="fmf-checklist-main">
                            <div className="fmf-checklist-top">
                              <span className={`fmf-badge ${badgeCls}`}>{KIND_LABEL[item.kind] || "MODUŁ"}</span>
                              {item.alreadyBuiltGuard && (
                                <span className="fmf-badge is-green-shield" style={{ fontSize: 10.5 }}>🛡 W KODZIE · NIE 2×</span>
                              )}
                              <span className="fmf-checklist-title">{item.titlePl}</span>
                              <span className="fmf-checklist-pct ots-tabular">{item.progressPct}%</span>
                            </div>
                            <div className="fmf-checklist-mini-bar">
                              <div className="fmf-checklist-mini-fill" style={{ width: `${Math.max(0, Math.min(100, item.progressPct))}%` }} />
                            </div>
                            {iFiles.length > 0 && (
                              <div className="fmf-notebook-chips">
                                {iFiles.slice(0, 4).map((fp) => (
                                  <span key={fp} className="fmf-badge is-slate" style={{ fontSize: 10.5 }}>{fp}</span>
                                ))}
                              </div>
                            )}
                            {item.evidencePl && (
                              <div className="fmf-checklist-evidence">{item.evidencePl}</div>
                            )}
                            {item.notebook?.userNotesPl && (
                              <div className="fmf-notebook-user-note">📝 {item.notebook.userNotesPl}</div>
                            )}
                            {isEditingItemNb && (
                              <div className="fmf-notebook-item-panel">
                                <div className="fmf-checklist-evidence"><strong>Co:</strong> {item.notebook?.whatPl || item.prompt}</div>
                                {item.notebook?.howItWorksPl && (
                                  <div className="fmf-checklist-evidence"><strong>Jak:</strong> {item.notebook.howItWorksPl}</div>
                                )}
                                {item.notebook?.doNotRebuildPl && (
                                  <div className="fmf-notebook-shield">🛡 {item.notebook.doNotRebuildPl}</div>
                                )}
                                <label className="fmf-field-label">
                                  Notatka punktu (czytana przez agenta i Nadzorcę)
                                  <textarea
                                    className="fmf-deck-textarea"
                                    rows={2}
                                    value={nbDraft.userNotesPl}
                                    onChange={(e) => setNbDraft((prev) => ({ ...prev, userNotesPl: e.target.value }))}
                                    placeholder="Np. Ten moduł jest już gotowy — rozbudowuj tylko testy."
                                  />
                                </label>
                                <label className="fmf-field-label">
                                  Gdzie w kodzie (pliki po przecinku)
                                  <input
                                    type="text"
                                    className="fmf-ollama-input"
                                    value={nbDraft.whereFilesText}
                                    onChange={(e) => setNbDraft((prev) => ({ ...prev, whereFilesText: e.target.value }))}
                                  />
                                </label>
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    className="fmf-btn fmf-btn-primary"
                                    style={{ minHeight: 32, fontSize: 11.5 }}
                                    disabled={busy}
                                    onClick={() => void handleSaveNb(project.id, item.id)}
                                  >
                                    💾 Zapisz
                                  </button>
                                  <button type="button" className="fmf-btn" style={{ minHeight: 32, fontSize: 11.5 }} onClick={() => setOpenNotebookKey("")}>
                                    Zamknij
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {onSaveNotebook && (
                              <button
                                type="button"
                                className="fmf-btn"
                                style={{ minHeight: 32, padding: "0 9px", fontSize: 11.5 }}
                                disabled={!connected}
                                onClick={() => openNotebookEditor(iNbKey, item.notebook)}
                              >
                                📓 Notatnik
                              </button>
                            )}
                            {item.status !== "VERIFIED_DONE" && (
                              <button
                                type="button"
                                className="fmf-btn"
                                style={{ minHeight: 32, padding: "0 10px", fontSize: 11.5 }}
                                disabled={!connected}
                                onClick={() => onEnqueueSinglePrompt(item.prompt || item.titlePl, item.titlePl, item.verifyTestFile)}
                                title="Wyślij ten punkt na przód kolejki 24/7"
                              >
                                ⚡ Kolejkuj
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="fmf-add-item-bar">
                    <select
                      aria-label={`Typ nowego punktu dla ${project.title}`}
                      value={itemKinds[project.id] || "wish"}
                      onChange={(e) => setItemKinds((prev) => ({ ...prev, [project.id]: e.target.value as ForgeProjectChecklistKind }))}
                      style={{ minHeight: 36, borderRadius: 6, padding: "0 8px", fontSize: 12 }}
                    >
                      <option value="wish">Życzenie</option>
                      <option value="module">Moduł</option>
                      <option value="prompt">Prompt</option>
                      <option value="test_contract">Test</option>
                    </select>
                    <input
                      type="text"
                      className="fmf-ollama-input"
                      style={{ minHeight: 36 }}
                      placeholder="+ Dopisz życzenie, moduł lub prompt do tego projektu…"
                      aria-label={`Nowy punkt checklisty dla ${project.title}`}
                      value={itemDrafts[project.id] || ""}
                      onChange={(e) => setItemDrafts((prev) => ({ ...prev, [project.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSubmitItem(project);
                      }}
                    />
                    <button
                      type="button"
                      className="fmf-btn"
                      style={{ minHeight: 36 }}
                      disabled={busy || !connected || !String(itemDrafts[project.id] || "").trim()}
                      onClick={() => void handleSubmitItem(project)}
                    >
                      Dodaj i kolejkuj
                    </button>
                  </div>
                </div>

                <div className="fmf-project-notes-wrap" data-testid={`forge-project-notes-${project.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="fmf-status-label">
                      🛡 DZIENNIK POTWIERDZEŃ AGENTA KONTROLUJĄCEGO ({project.confirmedNotes.length})
                    </span>
                    {project.confirmedNotes.length > 3 && (
                      <button
                        type="button"
                        className="fmf-btn"
                        style={{ minHeight: 28, fontSize: 11 }}
                        onClick={() => setExpandedNotes((prev) => ({ ...prev, [project.id]: !prev[project.id] }))}
                      >
                        {showAllNotes ? "Zwiń" : `Pokaż wszystkie (${project.confirmedNotes.length})`}
                      </button>
                    )}
                  </div>
                  {visibleNotes.length === 0 ? (
                    <div className="fmf-checklist-evidence" style={{ marginTop: 4 }}>
                      Brak jeszcze zapisanych odbiorów — kliknij „Potwierdź testem”, aby Agent Kontrolujący sprawdził projekt i zapisał pierwszą notatkę.
                    </div>
                  ) : (
                    <div className="fmf-notes-list">
                      {visibleNotes.map((note) => (
                        <div key={note.id} className="fmf-note-row">
                          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <span className="fmf-badge is-ok" style={{ fontSize: 10.5 }}>{note.statusBadge}</span>
                            <span className="fmf-account-sub">{note.authorPl} · {formatShortTime(note.at)}</span>
                          </div>
                          <div className="fmf-note-text">{note.notePl}</div>
                          {note.evidencePl && <div className="fmf-checklist-evidence">{note.evidencePl}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
