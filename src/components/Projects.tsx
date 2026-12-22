import { useEffect, useState } from "react";
import { store, uid } from "../lib/store";
import { useStore } from "../hooks/useStore";
import { importDocument } from "../lib/documents";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";
import { setDirty, usePersistentState } from "../lib/workspaceState";
import WorkspaceLayout from "./workspace/WorkspaceLayout";
import { openForgeWindowOnPc } from "../lib/desktop";

export default function Projects({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const { data, settings } = useStore();
  const [name, setName] = usePersistentState("projects", "draftName", "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDirty("projects", Boolean(name.trim()));
  }, [name]);

  const activeId = settings.activeProjectId;
  const active = data.projects.find((p) => p.id === activeId) || null;
  const files = data.projectFiles.filter((f) => f.projectId === activeId);

  const create = () => {
    const n = name.trim();
    if (!n) return;
    const id = uid();
    store.setData((d) =>
      d.projects.unshift({ id, name: n, instructions: "", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    store.setSettings({ activeProjectId: id });
    setName("");
  };

  const select = (id: string) => store.setSettings({ activeProjectId: id });

  const del = (id: string) => {
    if (!window.confirm("Usunąć projekt razem z jego dokumentami?")) return;
    store.setData((d) => {
      d.projects = d.projects.filter((p) => p.id !== id);
      d.projectFiles = d.projectFiles.filter((f) => f.projectId !== id);
    });
    if (activeId === id) store.setSettings({ activeProjectId: "" });
  };

  const editInstr = (v: string) =>
    store.setData((d) => {
      const p = d.projects.find((x) => x.id === activeId);
      if (p) {
        p.instructions = v;
        p.updatedAt = Date.now();
      }
    });

  const attach = async () => {
    setBusy(true);
    try {
      const doc = await importDocument();
      if (doc && activeId) {
        store.setData((d) =>
          d.projectFiles.unshift({
            id: uid(),
            projectId: activeId,
            name: doc.name,
            mime: doc.mime,
            text: doc.text,
            createdAt: Date.now(),
          }),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const leftPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p className="ows-pane-section-title">Kontekst projektu ({data.projects.length})</p>
      <button
        type="button"
        className={`ows-list-btn${!activeId ? " is-selected" : ""}`}
        aria-pressed={!activeId}
        onClick={() => select("")}
      >
        <span>🌐 Ogólny (bez projektu)</span>
      </button>
      {data.projects.map((p) => (
        <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            className={`ows-list-btn${p.id === activeId ? " is-selected" : ""}`}
            aria-pressed={p.id === activeId}
            onClick={() => select(p.id)}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📂 {p.name}</span>
          </button>
          <button type="button" className="x" aria-label="Usuń projekt" title="Usuń projekt" onClick={() => del(p.id)}>
            ✕
          </button>
        </div>
      ))}

      <div className="field" style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <input
          value={name}
          placeholder="Nowy projekt…"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <button type="button" className="btn" style={{ width: "auto", marginTop: 0 }} onClick={create}>
          Dodaj
        </button>
      </div>
    </div>
  );

  const rightPane = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p className="ows-pane-section-title">Dokumenty projektu ({files.length})</p>
      {!active ? (
        <p className="muted" style={{ fontSize: 12 }}>Wybierz projekt po lewej, aby zarządzać dokumentami.</p>
      ) : (
        <>
          <button type="button" className="btn primary" onClick={attach} disabled={busy}>
            {busy ? "Wczytuję…" : "📎 Dodaj dokument (PDF / tekst)"}
          </button>
          {files.length === 0 ? (
            <p className="muted" style={{ fontSize: 12 }}>Brak załączników w tym projekcie.</p>
          ) : (
            files.map((f) => (
              <div key={f.id} className="journal-card" style={{ padding: 8, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📄 {f.name}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{Math.round(f.text.length / 1000)}k zn. · {f.mime}</div>
                </div>
                <button
                  type="button"
                  className="x"
                  aria-label="Usuń dokument"
                  onClick={() => store.setData((d) => { d.projectFiles = d.projectFiles.filter((x) => x.id !== f.id); })}
                >
                  ✕
                </button>
              </div>
            ))
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="sheet" onClick={onClose}>
      <div {...dialogTrap} className="panel panel-wide ows-hosted" role="dialog" aria-modal="true" aria-label="Projekty i Workspace" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2>📁 Projekty / Workspace</h2>
            <button type="button" className="panel-close" onClick={onClose} aria-label="Zamknij" title="Zamknij (Esc)">×</button>
          </div>
        </div>
        <div className="panel-body">
          <WorkspaceLayout
            moduleId="projects"
            title={active ? `Projekt: ${active.name}` : "Projekty i Kontekst Pracy"}
            subtitle="Instrukcje systemowe oraz baza wiedzy projektu"
            breadcrumbs={["JARVIS", "Autonomia", "Projekty"]}
            saveStatus={name.trim() ? "dirty" : "saved"}
            leftLabel="Lista projektów"
            rightLabel="Dokumenty"
            defaultPanes={{ left: 260, right: 320, bottom: 160 }}
            left={leftPane}
            right={rightPane}
            onClose={onClose}
          >
            <div className="journal-card" style={{ padding: 12, marginBottom: 10, borderColor: "rgba(50, 217, 137, 0.38)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ minWidth: 200, flex: "1 1 260px" }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>⚒ Projekty Inżynierskie Forge i Autonomiczna Checklista 24/7</div>
                <p className="muted" style={{ fontSize: 12, margin: "4px 0 0" }}>
                  Podgląd każdego projektu osobno: co ma być zrobione, samoodhaczająca się checklista, werdykt „czy działa” oraz potwierdzone notatki Agenta Kontrolującego.
                </p>
              </div>
              <button
                type="button"
                className="btn primary"
                style={{ width: "auto", marginTop: 0, minHeight: 38 }}
                onClick={() => void openForgeWindowOnPc({ section: "projects" })}
                data-testid="projects-open-forge-projects-btn"
              >
                Otwórz Projekty w Forge →
              </button>
            </div>
            {active ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
                <div className="journal-card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Instrukcje kontekstowe projektu „{active.name}"</div>
                  <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
                    Gdy ten projekt jest aktywny, JARVIS w rozmowach i zadaniach automatycznie uwzględnia poniższe reguły oraz załączone dokumenty.
                  </p>
                  <textarea
                    className="ta"
                    style={{ minHeight: 220 }}
                    placeholder="Np. To projekt 'Praca'. Odpowiadaj formalnie, używaj kontekstu z dokumentów."
                    value={active.instructions}
                    onChange={(e) => editInstr(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div className="journal-card" style={{ padding: 16 }}>
                <h3 style={{ marginTop: 0 }}>Tryb Ogólny (bez wybranego projektu)</h3>
                <p className="muted" style={{ fontSize: 13 }}>
                  Wybierz istniejący projekt po lewej lub utwórz nowy, aby przypisać mu dedykowane instrukcje i dokumenty PDF/tekstowe.
                </p>
              </div>
            )}
          </WorkspaceLayout>
        </div>
        <div className="panel-foot">
          <button type="button" className="btn" onClick={onClose}>
            Zamknij
          </button>
        </div>
      </div>
    </div>
  );
}
