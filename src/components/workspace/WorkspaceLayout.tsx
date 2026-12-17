import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { HelpCircle, PanelBottom, PanelLeft, PanelRight, X } from "lucide-react";
import { usePaneSizes, type PaneSizesState } from "../../lib/workspaceState";
import ResizablePane from "./ResizablePane";

export interface WorkspaceLayoutProps {
  moduleId: string;
  title: string;
  subtitle?: string;
  breadcrumbs?: string[];
  saveStatus?: "saved" | "dirty" | "saving";
  toolbar?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  bottom?: ReactNode;
  leftLabel?: string;
  rightLabel?: string;
  bottomLabel?: string;
  defaultPanes?: Partial<PaneSizesState>;
  onClose?: () => void;
  onOpenHelp?: (moduleId: string) => void;
  children: ReactNode;
}

const SAVE_STATUS_TEXT: Record<"saved" | "dirty" | "saving", string> = {
  saved: "✓ Zapisano",
  dirty: "● Niezapisane zmiany",
  saving: "⏳ Zapisuję…",
};

export default function WorkspaceLayout({
  moduleId,
  title,
  subtitle,
  breadcrumbs,
  saveStatus = "saved",
  toolbar,
  left,
  right,
  bottom,
  leftLabel = "Struktura",
  rightLabel = "Inspektor",
  bottomLabel = "Konsola i walidacja",
  defaultPanes,
  onClose,
  onOpenHelp,
  children,
}: WorkspaceLayoutProps) {
  const { panes, setPaneSize, togglePaneCollapsed } = usePaneSizes(moduleId, defaultPanes);
  const [winWidth, setWinWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1920,
  );
  const [drawerSide, setDrawerSide] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setWinWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const rightAsDrawer = Boolean(right) && winWidth < 1366;
  const leftAsDrawer = Boolean(left) && winWidth < 1100;

  return (
    <section className="ows-root" data-module-id={moduleId} aria-label={title}>
      <header className="ows-header">
        <div className="ows-header-left">
          {breadcrumbs && breadcrumbs.length > 0 && (
            <div className="ows-header-crumbs" aria-label="Ścieżka nawigacji">
              {breadcrumbs.join(" › ")}
            </div>
          )}
          <div className="ows-header-title-row">
            <h2 className="ows-title">{title}</h2>
            {subtitle && <span className="ows-subtitle">{subtitle}</span>}
            <span className={`ows-save-pill is-${saveStatus}`}>{SAVE_STATUS_TEXT[saveStatus]}</span>
          </div>
        </div>
        <div className="ows-header-actions">
          {toolbar}
          {left && (
            <button
              type="button"
              className={`ows-tool-btn${!leftAsDrawer && !panes.leftCollapsed ? " is-on" : drawerSide === "left" ? " is-on" : ""}`}
              onClick={() => {
                if (leftAsDrawer) setDrawerSide((s) => (s === "left" ? null : "left"));
                else togglePaneCollapsed("left");
              }}
              title={leftLabel}
              aria-label={leftLabel}
            >
              <PanelLeft size={15} />
              <span>{leftLabel}</span>
            </button>
          )}
          {right && (
            <button
              type="button"
              className={`ows-tool-btn${!rightAsDrawer && !panes.rightCollapsed ? " is-on" : drawerSide === "right" ? " is-on" : ""}`}
              onClick={() => {
                if (rightAsDrawer) setDrawerSide((s) => (s === "right" ? null : "right"));
                else togglePaneCollapsed("right");
              }}
              title={rightLabel}
              aria-label={rightLabel}
            >
              <PanelRight size={15} />
              <span>{rightLabel}</span>
            </button>
          )}
          {bottom && (
            <button
              type="button"
              className={`ows-tool-btn${!panes.bottomCollapsed ? " is-on" : ""}`}
              onClick={() => togglePaneCollapsed("bottom")}
              title={bottomLabel}
              aria-label={bottomLabel}
            >
              <PanelBottom size={15} />
              <span>{bottomLabel}</span>
            </button>
          )}
          <button
            type="button"
            className="ows-tool-btn"
            onClick={() => {
              if (onOpenHelp) onOpenHelp(moduleId);
              else if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("jarvis:open-module-help", { detail: { moduleId } }));
              }
            }}
            title="Jak używać tego modułu?"
            aria-label="Jak używać?"
          >
            <HelpCircle size={15} />
            <span>Jak używać?</span>
          </button>
          {onClose && (
            <button
              type="button"
              className="ows-tool-btn ows-close-btn"
              onClick={onClose}
              title="Zamknij moduł (Esc)"
              aria-label="Zamknij moduł"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      <div className="ows-body">
        {left && !leftAsDrawer && (
          <ResizablePane
            side="left"
            size={panes.left}
            collapsed={panes.leftCollapsed}
            label={leftLabel}
            onResize={(px) => setPaneSize("left", px)}
            onToggleCollapse={() => togglePaneCollapsed("left")}
          >
            {left}
          </ResizablePane>
        )}

        <main className="ows-main">{children}</main>

        {right && !rightAsDrawer && (
          <ResizablePane
            side="right"
            size={panes.right}
            collapsed={panes.rightCollapsed}
            label={rightLabel}
            onResize={(px) => setPaneSize("right", px)}
            onToggleCollapse={() => togglePaneCollapsed("right")}
          >
            {right}
          </ResizablePane>
        )}
      </div>

      {bottom && (
        <ResizablePane
          side="bottom"
          size={panes.bottom}
          collapsed={panes.bottomCollapsed}
          label={bottomLabel}
          onResize={(px) => setPaneSize("bottom", px)}
          onToggleCollapse={() => togglePaneCollapsed("bottom")}
        >
          {bottom}
        </ResizablePane>
      )}

      {((leftAsDrawer && drawerSide === "left" && left) ||
        (rightAsDrawer && drawerSide === "right" && right)) && (
        <div
          className={`ows-drawer ows-drawer-${drawerSide}`}
          role="complementary"
          aria-label={drawerSide === "left" ? leftLabel : rightLabel}
        >
          <div className="ows-drawer-head">
            <span>{drawerSide === "left" ? leftLabel : rightLabel}</span>
            <button
              type="button"
              className="ows-tool-btn"
              onClick={() => setDrawerSide(null)}
              aria-label="Zamknij szufladę"
            >
              <X size={14} />
            </button>
          </div>
          <div className="ows-drawer-body">{drawerSide === "left" ? left : right}</div>
        </div>
      )}
    </section>
  );
}
