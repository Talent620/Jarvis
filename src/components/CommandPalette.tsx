import { useState, useRef, useEffect, useMemo } from "react";
import { rankCommands, type CommandItem } from "../lib/commandPalette";
import { captureContextSnapshot, saveCachedFix } from "../lib/contextSnapshotBuffer";
import { omniInvoke } from "../lib/omni/omniClient";
import { useEscape } from "../hooks/useEscape";
import { useModalFocusTrap } from "./Modal";

const QUICK_FIX_RE = /^(?:\/fix|zapisz\s+(?:w\s+)?do\s+poprawy|do\s+poprawy\s*[:-]?)\s+(.+)$/i;

export function extractQuickFixText(query: string): string | null {
  const m = String(query || "").trim().match(QUICK_FIX_RE);
  return m && m[1] ? m[1].trim() : null;
}

// ⌘K / Ctrl+K — spotlight do WSZYSTKIEGO: panele, narzędzia, akcje + szybki wpis `/fix` (0 tokenów).
export default function CommandPalette({
  commands,
  onClose,
  onQuickFixCaptured,
}: {
  commands: CommandItem[];
  onClose: () => void;
  onQuickFixCaptured?: (description: string) => void;
}) {
  useEscape(onClose);
  const dialogTrap = useModalFocusTrap();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const quickText = extractQuickFixText(q);
    if (quickText) {
      const quickCmd: CommandItem = {
        id: "__instant_fix__",
        title: `Zapisz do poprawy: „${quickText}”`,
        hint: "Instant Reflex · 0 tokenów · snapshot RAM",
        group: "⚡ /fix",
        icon: "🛠",
        run: () => {
          const snapshot = captureContextSnapshot();
          const saved = saveCachedFix(quickText, snapshot);
          void omniInvoke("forge.captureFix", {
            title: saved.title,
            description: quickText,
            snapshot,
          });
          if (onQuickFixCaptured) onQuickFixCaptured(quickText);
        },
      };
      return [quickCmd, ...rankCommands(q, commands, 8)];
    }
    return rankCommands(q, commands, 9);
  }, [q, commands, onQuickFixCaptured]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setSel(0); }, [q]);
  // Utrzymaj zaznaczony element w widoku.
  useEffect(() => {
    const child = listRef.current?.children[sel] as HTMLElement | undefined;
    if (child && typeof child.scrollIntoView === "function") {
      child.scrollIntoView({ block: "nearest" });
    }
  }, [sel]);

  const exec = (c?: CommandItem) => { if (!c) return; onClose(); setTimeout(() => c.run(), 0); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(Math.max(0, results.length - 1), s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setSel(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setSel(Math.max(0, results.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      exec(results[sel]);
    }
  };

  return (
    <div className="sheet cmdk-sheet" data-dialog="true" onClick={onClose}>
      <div
        {...dialogTrap}
        className="cmdk"
        role="dialog"
        aria-modal="true"
        aria-label="Szybkie polecenia"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="cmdk-input"
          value={q}
          placeholder="Szukaj lub wpisz `/fix opis usterki` (0 tokenów)…"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          aria-label="Szukaj polecenia"
          data-testid="cmdk-input"
        />
        <div className="cmdk-list" ref={listRef} role="listbox" aria-label="Lista poleceń">
          {results.length === 0 && <div className="cmdk-empty muted">Brak wyników{q ? ` dla „${q}”` : ""}.</div>}
          {results.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={i === sel}
              className={`cmdk-item ${i === sel ? "on" : ""}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => exec(c)}
              data-testid={`cmdk-item-${c.id}`}
            >
              <span className="cmdk-icon">{c.icon || "→"}</span>
              <span className="cmdk-title">{c.title}{c.hint ? <span className="cmdk-hint"> · {c.hint}</span> : null}</span>
              {c.group ? <span className="cmdk-group">{c.group}</span> : null}
            </button>
          ))}
        </div>
        <div className="cmdk-foot muted">↑↓ Home/End wybór · ⏎ wykonaj (/fix zapisuje od razu) · esc zamknij</div>
      </div>
    </div>
  );
}
