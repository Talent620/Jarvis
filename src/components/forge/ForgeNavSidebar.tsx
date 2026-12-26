/**
 * ForgeNavSidebar — autonomiczny lewy panel nawigacji JARVIS Forge Workbench.
 * 100% ES2019 safe.
 */
import {
  Activity,
  Bot,
  Cpu,
  FileCode2,
  FolderGit2,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { ForgeRunState } from "../../lib/forgeClient";
import { formatForgeMissionDisplay } from "../../lib/forgeMissionDisplay";
import type { ForgeNavSection } from "./forgeTypes";

export interface ForgeNavSidebarProps {
  activeSection: ForgeNavSection;
  backlogCount?: number;
  projectsCount?: number;
  missionsCount: number;
  agentsCount: number;
  changedFilesCount: number;
  evidenceCount: number;
  evolutionCount: number;
  providersCount: number;
  runs: ForgeRunState[];
  activeRun: ForgeRunState | null;
  onSelectSection: (section: ForgeNavSection) => void;
  onSelectRun: (run: ForgeRunState) => void;
  onSelectFile: (filePath: string) => void;
}

export default function ForgeNavSidebar({
  activeSection,
  backlogCount,
  projectsCount,
  missionsCount,
  agentsCount,
  changedFilesCount,
  evidenceCount,
  evolutionCount,
  providersCount,
  runs,
  activeRun,
  onSelectSection,
  onSelectRun,
  onSelectFile,
}: ForgeNavSidebarProps) {
  const navItems: Array<{ id: ForgeNavSection; label: string; hintPl: string; count?: number; icon: typeof LayoutDashboard }> = [
    { id: "overview", label: "Przegląd", hintPl: "Wybór silnika, router, kolejka 24/7 i status", icon: LayoutDashboard },
    { id: "backlog", label: "Lista zadań", hintPl: "Kategorie, darmowe 0 zł, Claude Code, Codex i Antigravity", count: backlogCount, icon: Activity },
    { id: "projects", label: "Projekty", hintPl: "Osobne projekty, auto-checklista i notatki Nadzorcy", count: projectsCount, icon: FolderGit2 },
    { id: "missions", label: "Misje i Słabe Punkty", hintPl: "Historia runów, błędy i pomysły", count: missionsCount, icon: Activity },
    { id: "fleet", label: "Flota agentów", hintPl: "Zewnętrzne CLI (Ultra, Codex, OpenCode)", count: agentsCount, icon: Bot },
    { id: "review", label: "Zmiany i Diff", hintPl: "Podgląd łatek, hot-swap i cofanie zmian", count: changedFilesCount, icon: FileCode2 },
    { id: "evidence", label: "Dowody i Testy", hintPl: "Logi, ślady wykonania i bramki PASS/FAIL", count: evidenceCount, icon: ShieldCheck },
    { id: "evolution", label: "Ewolucja", hintPl: "Poprawki, Shadow Mode i cykl dzienny 0 zł", count: evolutionCount, icon: Sparkles },
    { id: "providers", label: "Modele i Zasoby", hintPl: "Klucze API (.env), Ollama, konta OAuth", count: providersCount, icon: Cpu },
  ];

  return (
    <div className="smw-nav-sidebar">
      <nav aria-label="Nawigacja Jarvis Forge">
        <p className="smw-nav-group-label">Forge Workbench</p>
        <div className="smw-nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`smw-nav-item${isActive ? " is-active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                title={item.hintPl}
                onClick={() => onSelectSection(item.id)}
                data-testid={`forge-nav-${item.id}`}
              >
                <span className="smw-nav-item-main" style={{ alignItems: "flex-start" }}>
                  <Icon size={15} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
                  <span style={{ display: "grid", gap: 1, textAlign: "left" }}>
                    <span>{item.label}</span>
                    <span className="smw-nav-hint">{item.hintPl}</span>
                  </span>
                </span>
                {typeof item.count === "number" && (
                  <span className="smw-nav-count">{item.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {activeRun && activeRun.modifiedFiles.length > 0 && (
        <div>
          <p className="smw-nav-group-label">
            <FolderGit2 size={12} style={{ verticalAlign: "middle", marginRight: 5 }} aria-hidden="true" />
            Pliki misji ({activeRun.modifiedFiles.length})
          </p>
          <div className="smw-quick-list">
            {activeRun.modifiedFiles.slice(0, 6).map((f) => (
              <button
                key={f.path}
                type="button"
                className="smw-quick-btn"
                onClick={() => onSelectFile(f.path)}
                title={f.path}
              >
                <span className="smw-quick-btn-label">{f.path}</span>
                <span className="fmf-badge is-cyan">{f.action.slice(0, 3).toUpperCase()}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {runs.length > 0 && (
        <div>
          <p className="smw-nav-group-label">Ostatnie misje</p>
          <div className="smw-quick-list">
            {runs.slice(0, 4).map((r) => {
              const md = formatForgeMissionDisplay(r.goal);
              return (
                <button
                  key={r.id}
                  type="button"
                  className="smw-quick-btn"
                  onClick={() => onSelectRun(r)}
                  title={md.titlePl}
                >
                  <span className="smw-quick-btn-label">{md.titlePl}</span>
                  <span className="smw-nav-count">{r.progressPct}%</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
