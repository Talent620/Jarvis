import { detectLowPower, readDeviceHints } from "../lib/performanceProfile";

// Lekki „szkielet" ładowania ekranu — zamiast martwej pustki (fallback=null) podczas leniwego importu.
// Na słabym sprzęcie / przy „ogranicz ruch" (S9) szkielet jest STATYCZNY (bez migotania), by nie
// obciążać GPU. Pokazuje nazwę ładowanego ekranu, żeby użytkownik wiedział, co się otwiera.
export default function ScreenSkeleton({ name, onClose }: { name?: string; onClose?: () => void }): React.ReactElement {
  const lowPower = detectLowPower(readDeviceHints());
  const barClass = lowPower ? "skeleton-bar" : "skeleton-bar skeleton-shimmer";
  return (
    <div className="sheet" aria-busy="true" aria-live="polite" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="grabber" />
          <div className="panel-head-row">
            <h2 style={{ opacity: 0.85 }}>{name ? `Otwieram: ${name}…` : "Otwieram…"}</h2>
            {onClose && (
              <button type="button" className="panel-close" onClick={onClose} aria-label="Anuluj otwieranie" title="Zamknij">
                ×
              </button>
            )}
          </div>
        </div>
        <div className="panel-body">
          <div className={barClass} style={{ width: "70%", height: 18 }} />
          <div className={barClass} style={{ width: "100%", height: 44, marginTop: 12 }} />
          <div className={barClass} style={{ width: "90%", height: 44, marginTop: 10 }} />
          <div className={barClass} style={{ width: "60%", height: 44, marginTop: 10 }} />
        </div>
      </div>
    </div>
  );
}
