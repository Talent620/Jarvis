/**
 * JARVIS Adaptive Command Center — Samoobjaśniający Panel Pomocy („Jak używać?”)
 *
 * Realizuje Progressive Disclosure: skrótowe podsumowanie + realny status narzędzia +
 * bezpieczny przycisk „Uruchom przykład” na górze, a szczegóły techniczne, wymagania,
 * uprawnienia i rozwiązywanie problemów w zwijanych sekcjach poniżej.
 * Nie używa klasy `.sheet` (pełna zgodność ze strażnikiem modali).
 */
import { useEffect, useState } from "react";
import { HelpCircle, Keyboard, Play, Shield, Sparkles, Wrench, X } from "lucide-react";
import {
  evaluateRealModuleStatus,
  getModuleHelp,
  KEYBOARD_SHORTCUTS_LIST,
  type RealStatusContext,
} from "../../lib/moduleHelpCatalog";
import { applyLayoutPreset } from "../../lib/adaptiveLayout";
import type { SplitTab } from "../CommandRail";

export interface ModuleHelpDrawerProps {
  open: boolean;
  moduleId: string;
  statusContext: RealStatusContext;
  onClose: () => void;
  onRunPrompt: (prompt: string) => void;
  onOpenScreen: (screenId: string) => void;
  onOpenSplit: (tab: SplitTab) => void;
}

export default function ModuleHelpDrawer({
  open,
  moduleId,
  statusContext,
  onClose,
  onRunPrompt,
  onOpenScreen,
  onOpenSplit,
}: ModuleHelpDrawerProps) {
  const [tab, setTab] = useState<"guide" | "shortcuts">("guide");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const entry = getModuleHelp(moduleId);
  const status = evaluateRealModuleStatus(entry.id, statusContext);

  const runSafeExample = () => {
    const ex = entry.safeExample;
    if (!ex) return;
    onClose();
    if (ex.kind === "prompt") {
      onRunPrompt(ex.payload);
    } else if (ex.kind === "split") {
      onOpenSplit(ex.payload as SplitTab);
    } else if (ex.kind === "preset") {
      applyLayoutPreset(ex.payload as "focus" | "standard" | "operator" | "mission" | "research" | "developer");
    } else if (ex.kind === "screen") {
      onOpenScreen(ex.payload);
    }
  };

  return (
    <div
      className="acc-help-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="acc-help-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Pomoc: ${entry.title}`}
        data-testid="module-help-drawer"
      >
        <div className="acc-help-head">
          <div className="acc-help-title-wrap">
            <span className="acc-help-kicker">
              <HelpCircle size={13} aria-hidden="true" />
              <span>{entry.categoryLabel} · JAK UŻYWAĆ?</span>
            </span>
            <h3>{entry.title}</h3>
          </div>
          <div className="acc-help-head-actions">
            <button
              type="button"
              className={`acc-pill-btn${tab === "guide" ? " is-active" : ""}`}
              onClick={() => setTab("guide")}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Przewodnik</span>
            </button>
            <button
              type="button"
              className={`acc-pill-btn${tab === "shortcuts" ? " is-active" : ""}`}
              onClick={() => setTab("shortcuts")}
            >
              <Keyboard size={13} aria-hidden="true" />
              <span>Skróty</span>
            </button>
            <button
              type="button"
              className="acc-icon-square-btn"
              onClick={onClose}
              aria-label="Zamknij pomoc"
              title="Zamknij (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="acc-help-body">
          {tab === "guide" ? (
            <>
              <div className={`acc-help-status-card is-${status.health}`}>
                <div className="acc-help-status-row">
                  <span className="acc-help-status-dot" />
                  <strong>Stan rzeczywisty: {status.label}</strong>
                </div>
                <p>{status.detail}</p>
              </div>

              <section className="acc-help-lead">
                <p>
                  <strong>Czym jest:</strong> {entry.whatItIs}
                </p>
                <p>
                  <strong>Do czego służy:</strong> {entry.purpose}
                </p>
                {entry.safeExample && (
                  <div className="acc-help-example-box">
                    <div>
                      <strong>Bezpieczny start</strong>
                      <span>{entry.safeExample.description}</span>
                    </div>
                    <button
                      type="button"
                      className="acc-btn-primary"
                      onClick={runSafeExample}
                      data-testid="help-run-example-btn"
                    >
                      <Play size={14} aria-hidden="true" />
                      <span>{entry.safeExample.label}</span>
                    </button>
                  </div>
                )}
              </section>

              <details className="acc-help-section" open>
                <summary>
                  <Sparkles size={14} aria-hidden="true" />
                  <span>Co potrafi i jak używać krok po kroku</span>
                </summary>
                <div className="acc-help-section-body">
                  <strong>Możliwości:</strong>
                  <ul>
                    {entry.capabilities.map((cap, idx) => (
                      <li key={`cap-${idx}`}>{cap}</li>
                    ))}
                  </ul>
                  <strong>Instrukcja użycia:</strong>
                  <ol>
                    {entry.howToUse.map((step, idx) => (
                      <li key={`step-${idx}`}>{step}</li>
                    ))}
                  </ol>
                </div>
              </details>

              <details className="acc-help-section">
                <summary>
                  <Shield size={14} aria-hidden="true" />
                  <span>Wymagania i uprawnienia bezpieczeństwa</span>
                </summary>
                <div className="acc-help-section-body">
                  <strong>Wymagania:</strong>
                  <ul>
                    {entry.requirements.map((req, idx) => (
                      <li key={`req-${idx}`}>{req}</li>
                    ))}
                  </ul>
                  <p>
                    <strong>Wymagane uprawnienia:</strong> {entry.permissions}
                  </p>
                </div>
              </details>

              {entry.exampleCommands.length > 0 && (
                <details className="acc-help-section" open>
                  <summary>
                    <Play size={14} aria-hidden="true" />
                    <span>Przykładowe polecenia (kliknij, aby wysłać do JARVIS-a)</span>
                  </summary>
                  <div className="acc-help-cmd-list">
                    {entry.exampleCommands.map((cmd, idx) => (
                      <button
                        key={`cmd-${idx}`}
                        type="button"
                        className="acc-help-cmd-chip"
                        onClick={() => {
                          onClose();
                          onRunPrompt(cmd);
                        }}
                      >
                        „{cmd}”
                      </button>
                    ))}
                  </div>
                </details>
              )}

              <details className="acc-help-section">
                <summary>
                  <Wrench size={14} aria-hidden="true" />
                  <span>Rozwiązywanie najczęstszych problemów</span>
                </summary>
                <div className="acc-help-section-body">
                  <ul>
                    {entry.troubleshooting.map((tip, idx) => (
                      <li key={`fix-${idx}`}>{tip}</li>
                    ))}
                  </ul>
                </div>
              </details>
            </>
          ) : (
            <div className="acc-shortcuts-table">
              <p className="acc-muted">
                Skróty działają w całej aplikacji, abyś mógł jednym ruchem zmieniać panele, układy i szukać modułów.
              </p>
              {KEYBOARD_SHORTCUTS_LIST.map((item) => (
                <div key={item.keys} className="acc-shortcut-row">
                  <kbd className="acc-kbd">{item.keys}</kbd>
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
