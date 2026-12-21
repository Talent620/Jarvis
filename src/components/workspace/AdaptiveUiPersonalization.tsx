/**
 * JARVIS Adaptive Command Center — Centrum Personalizacji Przestrzeni Roboczej
 *
 * Osadzone w Ustawieniach (zakładka „Interfejs” #set-adaptive-ui) i dostępne 1-klikiem
 * z menu oraz paska górnego. Umożliwia pełną kontrolę wymiarów paneli, presetów,
 * profili nazwanych, widoczności modułów, paska szybkich akcji, skali tekstu, gęstości,
 * animacji oraz eksport/import JSON i powrót do ustawień domyślnych.
 */
import { useState } from "react";
import { Download, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { useMultiWindowPrefs, type UiScalePct } from "../../lib/windowRegistry";
import {
  LAYOUT_LIMITS,
  LAYOUT_PRESETS,
  QUICK_ACTION_CATALOG,
  applyLayoutPreset,
  applyNamedLayoutProfile,
  deleteNamedLayoutProfile,
  exportAdaptiveLayoutJson,
  importAdaptiveLayoutJson,
  resetAdaptiveLayoutToDefaults,
  restorePreviousDimensions,
  saveNamedLayoutProfile,
  setBottomPanelHeight,
  setBottomPanelOpen,
  setCenterMaxWidth,
  setLeftMenuMode,
  setLeftMenuWidth,
  setModuleHidden,
  setRightPanelOpen,
  setRightPanelWidth,
  toggleQuickActionItem,
  updateLayoutPrefs,
  useAdaptiveLayout,
  type DensityId,
  type MotionModeId,
  type TextScaleId,
} from "../../lib/adaptiveLayout";
import { NAV_ITEMS } from "../../lib/navHierarchy";
import { toast } from "../../lib/toast";

export interface AdaptiveUiPersonalizationProps {
  onCloseSettings?: () => void;
}

export default function AdaptiveUiPersonalization({ onCloseSettings }: AdaptiveUiPersonalizationProps) {
  const layout = useAdaptiveLayout();
  const [mwPrefs, updateMwPrefs] = useMultiWindowPrefs();
  const [profileName, setProfileName] = useState("");
  const [jsonBoxOpen, setJsonBoxOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");

  const handleSaveProfile = () => {
    const saved = saveNamedLayoutProfile(profileName);
    if (!saved) {
      toast("Podaj nazwę profilu układu (np. Praca poranna).");
      return;
    }
    setProfileName("");
    toast(`Zapisano profil układu „${saved.name}” ✓`);
  };

  const handleExport = () => {
    const raw = exportAdaptiveLayoutJson();
    setJsonText(raw);
    setJsonBoxOpen(true);
    try {
      void navigator.clipboard?.writeText(raw);
      toast("Konfiguracja JSON skopiowana do schowka i wyświetlona poniżej ✓");
    } catch {
      toast("Wygenerowano konfigurację JSON poniżej ✓");
    }
  };

  const handleImport = () => {
    const res = importAdaptiveLayoutJson(jsonText);
    if (res.ok) {
      toast("Zaimportowano i zastosowano konfigurację układu ✓");
      setJsonBoxOpen(false);
    } else {
      toast(`Błąd importu: ${res.error || "niepoprawny JSON"}`);
    }
  };

  return (
    <section
      id="set-adaptive-ui"
      className="acc-pers-root"
      aria-label="Centrum Personalizacji Przestrzeni Roboczej"
      data-testid="adaptive-personalization-center"
    >
      <div className="acc-pers-head">
        <div>
          <h3>🧭 Centrum Personalizacji Przestrzeni Roboczej</h3>
          <p className="muted">
            Dostosuj szerokości paneli, tryby pracy, widoczność modułów, skalę tekstu i własne profile układów.
            Wszystko zapisuje się automatycznie.
          </p>
        </div>
        <div className="acc-pers-head-btns">
          {layout.previousSnapshot && (
            <button
              type="button"
              className="acc-pill-btn"
              onClick={() => {
                restorePreviousDimensions();
                toast("Przywrócono poprzednie wymiary paneli ✓");
              }}
              data-testid="pers-restore-prev-btn"
            >
              ↺ Poprzednie wymiary
            </button>
          )}
          <button
            type="button"
            className="acc-pill-btn"
            onClick={() => {
              resetAdaptiveLayoutToDefaults();
              toast("Przywrócono domyślny układ JARVIS ✓");
            }}
            data-testid="pers-reset-defaults-btn"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Przywróć domyślne</span>
          </button>
        </div>
      </div>

      {/* 1. Gotowe Presety Układu */}
      <div className="acc-pers-block">
        <h4>Domyślne i aktywne tryby układu (Presety)</h4>
        <div className="acc-preset-grid" role="group" aria-label="Presety układu">
          {LAYOUT_PRESETS.filter((p) => p.id !== "custom").map((p) => {
            const on = layout.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className={`acc-preset-card${on ? " is-on" : ""}`}
                data-testid={`pers-preset-${p.id}`}
                onClick={() => {
                  applyLayoutPreset(p.id);
                  toast(`Zastosowano układ: ${p.shortLabel}`);
                }}
              >
                <div className="acc-preset-card-top">
                  <strong>{p.shortLabel}</strong>
                  {p.shortcut && <kbd className="acc-kbd">{p.shortcut}</kbd>}
                </div>
                <span>{p.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Rzeczywiste wymiary paneli i tryb menu */}
      <div className="acc-pers-block">
        <h4>Wymiary i zachowanie paneli</h4>
        <div className="acc-sliders-grid">
          <label className="acc-slider-row">
            <span>
              Lewe menu nawigacji: <b>{layout.leftWidth} px</b>
            </span>
            <input
              type="range"
              min={LAYOUT_LIMITS.leftMin}
              max={LAYOUT_LIMITS.leftMax}
              value={layout.leftWidth}
              onChange={(e) => setLeftMenuWidth(Number(e.target.value))}
              data-testid="pers-left-width-slider"
            />
          </label>

          <label className="acc-slider-row">
            <span>
              Prawy panel kontekstowy: <b>{layout.rightWidth} px</b>
            </span>
            <input
              type="range"
              min={LAYOUT_LIMITS.rightMin}
              max={LAYOUT_LIMITS.rightMax}
              value={layout.rightWidth}
              onChange={(e) => setRightPanelWidth(Number(e.target.value))}
              data-testid="pers-right-width-slider"
            />
          </label>

          <label className="acc-slider-row">
            <span>
              Dolny panel roboczy: <b>{layout.bottomHeight} px</b>
            </span>
            <input
              type="range"
              min={LAYOUT_LIMITS.bottomMin}
              max={LAYOUT_LIMITS.bottomMax}
              value={layout.bottomHeight}
              onChange={(e) => setBottomPanelHeight(Number(e.target.value))}
              data-testid="pers-bottom-height-slider"
            />
          </label>

          <label className="acc-slider-row">
            <span>
              Maksymalna szerokość głównej rozmowy:{" "}
              <b>{layout.centerMaxWidth === "full" ? "Pełna szerokość" : `${layout.centerMaxWidth} px`}</b>
            </span>
            <div className="acc-inline-controls">
              <input
                type="range"
                min={LAYOUT_LIMITS.centerMin}
                max={LAYOUT_LIMITS.centerMax}
                value={layout.centerMaxWidth === "full" ? LAYOUT_LIMITS.centerMax : layout.centerMaxWidth}
                onChange={(e) => setCenterMaxWidth(Number(e.target.value))}
                data-testid="pers-center-width-slider"
              />
              <button
                type="button"
                className={`acc-pill-btn${layout.centerMaxWidth === "full" ? " is-active" : ""}`}
                onClick={() => setCenterMaxWidth(layout.centerMaxWidth === "full" ? 1120 : "full")}
              >
                Pełna
              </button>
            </div>
          </label>
        </div>

        <div className="acc-toggles-row">
          <div className="acc-control-group">
            <span className="acc-muted">Tryb lewego menu:</span>
            <div className="chips">
              {([
                { id: "expanded", label: "Rozwinięte" },
                { id: "icons", label: "Pasek ikon" },
                { id: "hidden", label: "Ukryte" },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`chip${layout.leftMode === m.id ? " on" : ""}`}
                  onClick={() => setLeftMenuMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="acc-control-group">
            <span className="acc-muted">Panele pomocnicze:</span>
            <div className="chips">
              <button
                type="button"
                className={`chip${layout.rightOpen ? " on" : ""}`}
                onClick={() => setRightPanelOpen(!layout.rightOpen)}
              >
                {layout.rightOpen ? "Prawy panel: Widoczny" : "Prawy panel: Ukryty"}
              </button>
              <button
                type="button"
                className={`chip${layout.bottomOpen ? " on" : ""}`}
                onClick={() => setBottomPanelOpen(!layout.bottomOpen)}
              >
                {layout.bottomOpen ? "Dolny panel: Widoczny" : "Dolny panel: Ukryty"}
              </button>
              <button
                type="button"
                className={`chip${layout.prefs.autoContextRightPanel ? " on" : ""}`}
                onClick={() => updateLayoutPrefs({ autoContextRightPanel: !layout.prefs.autoContextRightPanel })}
              >
                Auto-kontekst prawego panelu
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Czytelność, gęstość, animacje */}
      <div className="acc-pers-block">
        <h4>Typografia, gęstość i ergonomia wielogodzinna</h4>
        <div className="acc-toggles-row">
          <div className="acc-control-group">
            <span className="acc-muted">Rozmiar tekstu:</span>
            <div className="chips">
              {([
                { id: "sm", label: "Mały (92%)" },
                { id: "md", label: "Normalny (100%)" },
                { id: "lg", label: "Duży (108%)" },
                { id: "xl", label: "Bardzo duży (116%)" },
              ] as Array<{ id: TextScaleId; label: string }>).map((ts) => (
                <button
                  key={ts.id}
                  type="button"
                  data-testid={`pers-text-${ts.id}`}
                  className={`chip${layout.prefs.textScale === ts.id ? " on" : ""}`}
                  onClick={() => updateLayoutPrefs({ textScale: ts.id })}
                >
                  {ts.label}
                </button>
              ))}
            </div>
          </div>

          <div className="acc-control-group">
            <span className="acc-muted">Gęstość interfejsu:</span>
            <div className="chips">
              {([
                { id: "compact", label: "Kompaktowa" },
                { id: "comfortable", label: "Komfortowa" },
                { id: "spacious", label: "Przestronna" },
              ] as Array<{ id: DensityId; label: string }>).map((dn) => (
                <button
                  key={dn.id}
                  type="button"
                  data-testid={`pers-density-${dn.id}`}
                  className={`chip${layout.prefs.density === dn.id ? " on" : ""}`}
                  onClick={() => updateLayoutPrefs({ density: dn.id })}
                >
                  {dn.label}
                </button>
              ))}
            </div>
          </div>

          <div className="acc-control-group">
            <span className="acc-muted">Animacje:</span>
            <div className="chips">
              {([
                { id: "normal", label: "Płynne" },
                { id: "reduced", label: "Ograniczone" },
                { id: "off", label: "Wyłączone" },
              ] as Array<{ id: MotionModeId; label: string }>).map((an) => (
                <button
                  key={an.id}
                  type="button"
                  className={`chip${layout.prefs.animations === an.id ? " on" : ""}`}
                  onClick={() => updateLayoutPrefs({ animations: an.id })}
                >
                  {an.label}
                </button>
              ))}
            </div>
          </div>

          <div className="acc-control-group">
            <span className="acc-muted">Elementy głównego ekranu:</span>
            <div className="chips">
              <button
                type="button"
                className={`chip${layout.prefs.showQuickActionsBar ? " on" : ""}`}
                onClick={() => updateLayoutPrefs({ showQuickActionsBar: !layout.prefs.showQuickActionsBar })}
              >
                Pasek szybkich akcji
              </button>
              <button
                type="button"
                className={`chip${layout.prefs.showExecutionFlow ? " on" : ""}`}
                onClick={() => updateLayoutPrefs({ showExecutionFlow: !layout.prefs.showExecutionFlow })}
              >
                Pasek przepływu wykonania
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Konfigurowalny Pasek Szybkich Akcji + Widoczność Modułów */}
      <div className="acc-pers-block">
        <h4>Pasek szybkich akcji &amp; widoczność modułów w menu</h4>
        <p className="muted" style={{ fontSize: 12 }}>
          Wybierz skróty paska szybkich akcji nad rozmową (maks. 10):
        </p>
        <div className="chips" style={{ marginBottom: 10 }}>
          {QUICK_ACTION_CATALOG.map((qa) => {
            const on = layout.nav.quickActionIds.indexOf(qa.id) >= 0;
            return (
              <button
                key={qa.id}
                type="button"
                className={`chip${on ? " on" : ""}`}
                onClick={() => toggleQuickActionItem(qa.id)}
              >
                {on ? "✓ " : ""}{qa.label}
              </button>
            );
          })}
        </div>

        <details className="acc-help-section" data-testid="pers-modules-details">
          <summary data-testid="pers-modules-summary">Pokaż / ukryj wybrane moduły w lewym menu ({NAV_ITEMS.length} modułów)</summary>
          <div className="acc-modules-vis-grid">
            {NAV_ITEMS.filter((it) => it.id !== "chat" && it.id !== "settings").map((item) => {
              const hidden = layout.nav.hiddenModules.indexOf(item.id) >= 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`pers-mod-vis-${item.id}`}
                  className={`acc-mod-vis-btn${hidden ? " is-hidden" : ""}`}
                  onClick={() => setModuleHidden(item.id, !hidden)}
                >
                  <span>{hidden ? "Ukryty" : "Widoczny"}</span>
                  <strong>{item.label}</strong>
                </button>
              );
            })}
          </div>
        </details>
      </div>

      {/* 4b. Pulpit wielooknowy (Multi-Window) i Skala czytelności UI */}
      <div className="acc-pers-block" data-testid="multiwindow-settings-card">
        <h4>Pulpit wielooknowy (Multi-Window) &amp; Skala czytelności</h4>
        <div style={{ display: "grid", gap: 8 }}>
          <label className="smw-winmgr-toggle">
            <input
              type="checkbox"
              checked={mwPrefs.openModulesInSeparateWindow}
              onChange={(e) => updateMwPrefs({ openModulesInSeparateWindow: e.target.checked })}
              data-testid="settings-pref-separate-windows"
            />
            <span>Domyślnie otwieraj główne moduły JARVIS w osobnych oknach (Electron)</span>
          </label>
          <label className="smw-winmgr-toggle">
            <input
              type="checkbox"
              checked={mwPrefs.alwaysSeparateForge}
              onChange={(e) => updateMwPrefs({ alwaysSeparateForge: e.target.checked })}
              data-testid="settings-pref-separate-forge"
            />
            <span>Zawsze otwieraj Jarvis Forge w niezależnym oknie Workbench</span>
          </label>
          <label className="smw-winmgr-toggle">
            <input
              type="checkbox"
              checked={mwPrefs.restoreWindowsOnStartup}
              onChange={(e) => updateMwPrefs({ restoreWindowsOnStartup: e.target.checked })}
              data-testid="settings-pref-restore-windows"
            />
            <span>Przywracaj ostatnio otwarte okna modułów przy uruchomieniu</span>
          </label>
          <div className="smw-winmgr-scale-row">
            <span>Skala czytelności interfejsu:</span>
            <div className="smw-seg-group" role="group" aria-label="Skala czytelności interfejsu">
              {([100, 110, 125] as UiScalePct[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  className={`smw-seg-btn${mwPrefs.uiScale === sc ? " is-active" : ""}`}
                  aria-pressed={mwPrefs.uiScale === sc}
                  data-testid={`settings-ui-scale-${sc}`}
                  onClick={() => updateMwPrefs({ uiScale: sc })}
                >
                  {sc}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 5. Zapisywanie własnych nazwanych profili i Eksport/Import */}
      <div className="acc-pers-block">
        <h4>Własne profile układów &amp; Eksport / Import</h4>
        <div className="acc-inline-form">
          <input
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveProfile()}
            placeholder="Nazwa własnego profilu (np. Praca nad kodem)…"
            aria-label="Nazwa nowego profilu układu"
            data-testid="pers-profile-name-input"
          />
          <button
            type="button"
            className="acc-btn-primary"
            onClick={handleSaveProfile}
            disabled={!profileName.trim()}
            data-testid="pers-save-profile-btn"
          >
            <Save size={14} aria-hidden="true" /> Zapisz bieżący układ
          </button>
        </div>

        {layout.profiles.length > 0 && (
          <div className="acc-profiles-list" data-testid="pers-profiles-list">
            {layout.profiles.map((prof) => (
              <div key={prof.id} className="acc-profile-item">
                <button
                  type="button"
                  className="acc-profile-apply"
                  onClick={() => {
                    applyNamedLayoutProfile(prof.id);
                    toast(`Załadowano profil „${prof.name}” ✓`);
                    onCloseSettings?.();
                  }}
                >
                  <strong>{prof.name}</strong>
                  <span>
                    Lewe {prof.snapshot.leftWidth} px · Prawy {prof.snapshot.rightOpen ? `${prof.snapshot.rightWidth} px` : "ukryty"}
                  </span>
                </button>
                <button
                  type="button"
                  className="acc-icon-square-btn"
                  aria-label={`Usuń profil ${prof.name}`}
                  onClick={() => deleteNamedLayoutProfile(prof.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="acc-row-actions" style={{ marginTop: 10 }}>
          <button type="button" className="acc-pill-btn" onClick={handleExport} data-testid="pers-export-json-btn">
            <Download size={13} aria-hidden="true" /> Eksportuj konfigurację JSON
          </button>
          <button
            type="button"
            className="acc-pill-btn"
            onClick={() => setJsonBoxOpen((v) => !v)}
            data-testid="pers-toggle-import-btn"
          >
            <Upload size={13} aria-hidden="true" /> {jsonBoxOpen ? "Ukryj okno JSON" : "Importuj JSON"}
          </button>
        </div>

        {jsonBoxOpen && (
          <div className="acc-json-box">
            <textarea
              rows={5}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder="Wklej wyeksportowaną konfigurację JSON układu…"
              aria-label="Konfiguracja JSON układu"
            />
            <button type="button" className="acc-btn-primary" onClick={handleImport} data-testid="pers-apply-import-btn">
              Zastosuj JSON
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
