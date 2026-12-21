/**
 * ForgeCommandPalette — natywny <dialog> palety komend i globalnego wyszukiwania (Ctrl+Shift+P).
 * Zgodny z Modern Web Guidance (<dialog>, Esc, autofocus, bez ręcznych ról ARIA na modalnym dialogu).
 * 100% ES2019 safe.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Command, X } from "lucide-react";

export interface ForgePaletteCommand {
  id: string;
  group: string;
  label: string;
  detail?: string;
  keywords?: string;
  run: () => void;
}

export interface ForgeCommandPaletteProps {
  open: boolean;
  commands: ForgePaletteCommand[];
  onClose: () => void;
}

export default function ForgeCommandPalette({ open, commands, onClose }: ForgeCommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 30);
    return commands
      .filter((cmd) => {
        const hay = `${cmd.group} ${cmd.label} ${cmd.detail || ""} ${cmd.keywords || ""}`.toLowerCase();
        return hay.indexOf(q) !== -1;
      })
      .slice(0, 30);
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      setQuery("");
      try {
        if (typeof dlg.showModal === "function") {
          if (!dlg.open) dlg.showModal();
        } else {
          dlg.setAttribute("open", "true");
        }
      } catch {
        dlg.setAttribute("open", "true");
      }
      setTimeout(() => {
        try { inputRef.current?.focus(); } catch { /* ignore */ }
      }, 0);
    } else {
      try {
        if (typeof dlg.close === "function" && dlg.open) dlg.close();
        else dlg.removeAttribute("open");
      } catch {
        dlg.removeAttribute("open");
      }
    }
  }, [open]);

  if (!open) return null;

  const runItem = (item?: ForgePaletteCommand) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <dialog
      ref={dialogRef}
      className="smw-dialog smw-palette-dialog"
      aria-labelledby="forge-palette-title"
      data-testid="forge-command-palette"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="smw-dialog-head">
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Command size={16} aria-hidden="true" />
          <h1 id="forge-palette-title" className="smw-dialog-title">Paleta komend i wyszukiwanie</h1>
        </div>
        <button type="button" className="fmf-btn" onClick={onClose} aria-label="Zamknij paletę komend">
          <X size={14} aria-hidden="true" />
          <span>Esc</span>
        </button>
      </div>
      <div className="smw-dialog-body">
        <label htmlFor="forge-palette-search" className="muted">
          Szukaj widoku, akcji, misji, pliku lub modelu w Forge:
        </label>
        <input
          ref={inputRef}
          id="forge-palette-search"
          type="search"
          className="smw-palette-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="np. review, focus, qwen, rollback, misje…"
          data-testid="forge-palette-input"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelectedIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelectedIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              runItem(filtered[selectedIndex]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />
        {filtered.length === 0 ? (
          <p className="muted" style={{ margin: "6px 0" }}>Brak pasujących poleceń dla „{query}”.</p>
        ) : (
          <div style={{ display: "grid", gap: 4 }}>
            {filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                className={`smw-palette-item${idx === selectedIndex ? " is-selected" : ""}`}
                onClick={() => runItem(cmd)}
                data-testid={`forge-palette-item-${cmd.id}`}
              >
                <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <strong style={{ fontWeight: 600 }}>{cmd.label}</strong>
                  {cmd.detail && <span className="muted" style={{ fontSize: 12 }}>{cmd.detail}</span>}
                </span>
                <span className="fmf-badge is-cyan">{cmd.group}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
