import { useEffect, useState } from "react";
import { ArrowLeft, Star, X } from "lucide-react";
import { breadcrumbsFor } from "../../lib/workspaceNav";
import {
  isDirty,
  isFavorite,
  subscribeWorkspaceState,
  toggleFavorite,
} from "../../lib/workspaceState";

export interface WorkspaceBreadcrumbsProps {
  screenId: string;
  canBack: boolean;
  onBack: () => void;
  onCloseToChat: () => void;
}

export default function WorkspaceBreadcrumbs({
  screenId,
  canBack,
  onBack,
  onCloseToChat,
}: WorkspaceBreadcrumbsProps) {
  const [, setTick] = useState(0);

  useEffect(() => subscribeWorkspaceState(() => setTick((n) => n + 1)), []);

  const crumbs = breadcrumbsFor(screenId);
  const dirty = isDirty(screenId);
  const fav = isFavorite(screenId);

  return (
    <div className="ows-breadcrumbs" role="navigation" aria-label="Ścieżka aktywnego modułu">
      <div className="ows-bc-left">
        {canBack && (
          <button
            type="button"
            className="ows-bc-btn"
            onClick={onBack}
            title="Wróć do poprzedniego modułu"
            aria-label="Wróć"
          >
            <ArrowLeft size={13} />
            <span>Wstecz</span>
          </button>
        )}
        <span className="ows-bc-trail">
          {crumbs.map((part, idx) => (
            <span key={`${idx}-${part}`} className="ows-bc-item">
              {idx > 0 && <span className="ows-bc-sep" aria-hidden="true">›</span>}
              <span className={idx === crumbs.length - 1 ? "is-current" : ""}>{part}</span>
            </span>
          ))}
        </span>
      </div>

      <div className="ows-bc-right">
        <span className={`ows-save-pill ${dirty ? "is-dirty" : "is-saved"}`}>
          {dirty ? "● Niezapisane zmiany" : "✓ Zapisano"}
        </span>
        <button
          type="button"
          className={`ows-bc-btn${fav ? " is-fav" : ""}`}
          onClick={() => toggleFavorite(screenId)}
          title={fav ? "Usuń moduł z ulubionych" : "Dodaj moduł do ulubionych"}
          aria-label={fav ? "Usuń z ulubionych" : "Dodaj do ulubionych"}
        >
          <Star size={13} fill={fav ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          className="ows-bc-btn"
          onClick={onCloseToChat}
          title="Zamknij moduł i wróć do czatu (Esc)"
          aria-label="Wróć do czatu"
        >
          <X size={13} />
          <span>Czat</span>
        </button>
      </div>
    </div>
  );
}
