/**
 * JARVIS 7.0 — Window Manager (natywny <dialog> — zgodny z Modern Web Guidance i modalMigrationGuard)
 *
 * Centralne zarządzanie wszystkimi otwartymi oknami Electron, preferencjami Multi-Window,
 * skalą interfejsu (100/110/125%) oraz szybkim otwieraniem głównych modułów w osobnych oknach.
 *
 * 100% ES2019 safe.
 */
import { useEffect, useRef } from "react";
import { AppWindow, ExternalLink, Hammer, Layers, X } from "lucide-react";
import {
  closeModuleWindowOnPc,
  focusModuleWindowOnPc,
  isDesktop,
  openForgeWindowOnPc,
  openModuleWindowOnPc,
} from "../../lib/desktop";
import { toast } from "../../lib/toast";
import {
  WINDOW_MODULE_CATALOG,
  useMultiWindowPrefs,
  useOpenWindowsList,
  type UiScalePct,
} from "../../lib/windowRegistry";

export interface WindowManagerPopoverProps {
  open: boolean;
  onClose: () => void;
  onOpenInCurrent?: (moduleId: string) => void;
}

const QUICK_DETACH_IDS = [
  "forge",
  "worldBrain",
  "tasks",
  "projects",
  "browserOperator",
  "sales",
  "finance",
  "integrations",
  "settings",
];

export default function WindowManagerPopover({
  open,
  onClose,
  onOpenInCurrent,
}: WindowManagerPopoverProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const windows = useOpenWindowsList();
  const [prefs, updatePrefs] = useMultiWindowPrefs();
  const desktopEnv = isDesktop();

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (typeof el.showModal === "function") {
        if (!el.open) {
          try {
            el.showModal();
          } catch {
            el.setAttribute("open", "true");
          }
        }
      } else {
        el.setAttribute("open", "true");
      }
    } else if (el.open) {
      if (typeof el.close === "function") {
        try {
          el.close();
        } catch {
          el.removeAttribute("open");
        }
      } else {
        el.removeAttribute("open");
      }
    }
  }, [open]);

  if (!open) return null;

  const quickModules = QUICK_DETACH_IDS
    .map((id) => WINDOW_MODULE_CATALOG.find((m) => m.moduleId === id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  const openModule = async (moduleId: string) => {
    if (moduleId === "forge") {
      const r = await openForgeWindowOnPc();
      if (r.ok) {
        toast(r.reused ? "Aktywowano istniejące okno Forge." : "Otwarto Jarvis Forge w osobnym oknie.");
        onClose();
        return;
      }
    } else if (desktopEnv) {
      const r = await openModuleWindowOnPc(moduleId);
      if (r.ok) {
        toast(r.reused ? `Aktywowano okno: ${moduleId}.` : `Otwarto ${moduleId} w osobnym oknie.`);
        onClose();
        return;
      }
    }
    if (onOpenInCurrent) {
      onOpenInCurrent(moduleId);
      onClose();
    } else {
      await openModuleWindowOnPc(moduleId);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="smw-dialog smw-winmgr-dialog"
      aria-label="Menedżer okien JARVIS 7.0"
      data-testid="window-manager-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="smw-dialog-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Layers size={16} aria-hidden="true" />
          <span>Menedżer okien JARVIS ({windows.length})</span>
        </span>
        <button
          type="button"
          className="smw-action-btn"
          onClick={onClose}
          aria-label="Zamknij menedżer okien"
          data-testid="winmgr-close-btn"
        >
          <X size={15} />
        </button>
      </div>

      <div className="smw-dialog-body">
        <div className="smw-winmgr-section">
          <div className="smw-winmgr-section-head">
            <strong>Otwarte okna ({windows.length})</strong>
            <span className="smw-winmgr-hint">
              {desktopEnv ? "Wspólny proces Electron · żywa synchronizacja" : "Tryb przeglądarki · podgląd"}
            </span>
          </div>
          <div className="smw-winmgr-list" data-testid="winmgr-open-list">
            {windows.map((w) => {
              const statusLabel = w.isFocused ? "Aktywne" : w.isMinimized ? "Zminimalizowane" : "Otwarte";
              return (
                <div
                  key={w.moduleId}
                  className={`smw-winmgr-row${w.isFocused ? " is-focused" : ""}`}
                  data-testid={`winmgr-row-${w.moduleId}`}
                >
                  <AppWindow size={16} aria-hidden="true" />
                  <div className="smw-winmgr-row-main">
                    <span className="smw-winmgr-title">{w.title}</span>
                    <span className="smw-winmgr-meta">
                      {statusLabel} · {w.mode === "main" ? "Okno główne" : w.mode === "standalone" ? "Standalone IDE" : "Moduł"}
                    </span>
                  </div>
                  <div className="smw-winmgr-row-actions">
                    <button
                      type="button"
                      className="smw-action-btn"
                      data-testid={`winmgr-focus-${w.moduleId}`}
                      onClick={() => {
                        if (desktopEnv) {
                          void focusModuleWindowOnPc(w.moduleId);
                        }
                        onClose();
                      }}
                    >
                      Aktywuj
                    </button>
                    {w.mode !== "main" && (
                      <button
                        type="button"
                        className="smw-action-btn is-danger"
                        data-testid={`winmgr-close-${w.moduleId}`}
                        onClick={() => {
                          void closeModuleWindowOnPc(w.moduleId);
                        }}
                      >
                        Zamknij
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="smw-winmgr-section">
          <div className="smw-winmgr-section-head">
            <strong>Otwórz moduł w osobnym oknie</strong>
            <button
              type="button"
              className="smw-action-btn is-accent"
              data-testid="winmgr-open-forge-btn"
              onClick={() => { void openModule("forge"); }}
            >
              <Hammer size={14} aria-hidden="true" />
              <span>Otwórz Forge</span>
            </button>
          </div>
          <div className="smw-winmgr-grid">
            {quickModules.map((m) => {
              const isOpen = windows.some((w) => w.moduleId === m.moduleId);
              return (
                <button
                  key={m.moduleId}
                  type="button"
                  className={`smw-winmgr-tile${isOpen ? " is-open" : ""}`}
                  data-testid={`winmgr-launch-${m.moduleId}`}
                  onClick={() => { void openModule(m.moduleId); }}
                >
                  <span>
                    <strong>{m.shortLabel}</strong>
                    <small>{isOpen ? "Otwarte — aktywuj" : m.defaultSize}</small>
                  </span>
                  <ExternalLink size={13} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="smw-winmgr-section">
          <strong>Preferencje pulpitu wielooknowego</strong>
          <label className="smw-winmgr-toggle">
            <input
              type="checkbox"
              checked={prefs.openModulesInSeparateWindow}
              onChange={(e) => updatePrefs({ openModulesInSeparateWindow: e.target.checked })}
              data-testid="winmgr-pref-separate"
            />
            <span>Domyślnie otwieraj główne moduły w osobnych oknach (Electron)</span>
          </label>
          <label className="smw-winmgr-toggle">
            <input
              type="checkbox"
              checked={prefs.alwaysSeparateForge}
              onChange={(e) => updatePrefs({ alwaysSeparateForge: e.target.checked })}
              data-testid="winmgr-pref-forge"
            />
            <span>Zawsze otwieraj Jarvis Forge w niezależnym oknie Workbench</span>
          </label>
          <label className="smw-winmgr-toggle">
            <input
              type="checkbox"
              checked={prefs.restoreWindowsOnStartup}
              onChange={(e) => updatePrefs({ restoreWindowsOnStartup: e.target.checked })}
              data-testid="winmgr-pref-restore"
            />
            <span>Przywracaj otwarte okna modułów przy kolejnym uruchomieniu</span>
          </label>
          <div className="smw-winmgr-scale-row">
            <span>Skala czytelności całego interfejsu:</span>
            <div className="smw-seg-group" role="group" aria-label="Skala interfejsu JARVIS">
              {([100, 110, 125] as UiScalePct[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  className={`smw-seg-btn${prefs.uiScale === sc ? " is-active" : ""}`}
                  aria-pressed={prefs.uiScale === sc}
                  data-testid={`winmgr-scale-${sc}`}
                  onClick={() => updatePrefs({ uiScale: sc })}
                >
                  {sc}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="smw-dialog-foot">
        <button type="button" className="smw-action-btn" onClick={onClose}>
          Gotowe
        </button>
      </div>
    </dialog>
  );
}
