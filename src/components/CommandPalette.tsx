import { useState, useRef, useEffect, useMemo } from "react";
import { rankCommands, type CommandItem } from "../lib/commandPalette";
import { captureContextSnapshot, saveCachedFix } from "../lib/contextSnapshotBuffer";
import { omniInvoke } from "../lib/omni/omniClient";
import { recallEverything } from "../lib/recall";
import { listAutonomousTasks } from "../lib/autonomousTasks";
import { canonicalWindowModuleId, openModuleSmart } from "../lib/windowRegistry";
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
  onOpenScreen,
}: {
  commands: CommandItem[];
  onClose: () => void;
  onQuickFixCaptured?: (description: string) => void;
  onOpenScreen?: (screenId: string) => void;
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
    const base = rankCommands(q, commands, 9);
    const trimmed = q.trim();
    if (trimmed.length < 2) return base;
    // Prawdziwe wyszukiwanie globalne (Recall + zadania autonomiczne — zero atrap)
    const extra: CommandItem[] = [];
    try {
      const hits = recallEverything(trimmed, 5);
      for (let i = 0; i < hits.length; i++) {
        const h = hits[i];
        const targetScreen =
          h.type === "Zadanie" ? "tasks"
            : h.type === "Projekt" ? "projects"
              : h.type === "Lead" ? "sales"
                : h.type === "Pamięć" ? "memory"
                  : h.type === "Dziennik" ? "journal"
                    : "recall";
        extra.push({
          id: `gsearch:${h.id}`,
          title: h.title,
          hint: `${h.type}${h.text ? ` · ${h.text.slice(0, 60)}` : ""}`,
          group: "Wyszukiwanie",
          icon: "🔎",
          run: () => {
            if (onOpenScreen) onOpenScreen(targetScreen);
          },
        });
      }
    } catch {
      /* izolacja błędu indeksu */
    }
    try {
      const qLow = trimmed.toLowerCase();
      const auto = listAutonomousTasks().filter((t) => (t.goal || t.id).toLowerCase().indexOf(qLow) >= 0).slice(0, 3);
      for (let i = 0; i < auto.length; i++) {
        const t = auto[i];
        extra.push({
          id: `gauto:${t.id}`,
          title: t.goal || t.id,
          hint: `Autonomia · ${t.status}`,
          group: "Agenci",
          icon: "🤖",
          run: () => {
            if (onOpenScreen) onOpenScreen("goalStatus");
          },
        });
      }
    } catch {
      /* ignore */
    }
    return [...base, ...extra].slice(0, 14);
  }, [q, commands, onQuickFixCaptured, onOpenScreen]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setSel(0); }, [q]);
  // Utrzymaj zaznaczony element w widoku.
  useEffect(() => {
    const child = listRef.current?.children[sel] as HTMLElement | undefined;
    if (child && typeof child.scrollIntoView === "function") {
      child.scrollIntoView({ block: "nearest" });
    }
  }, [sel]);

  const exec = (c?: CommandItem, forceNewWindow = false) => {
    if (!c) return;
    onClose();
    if (forceNewWindow) {
      const modId = canonicalWindowModuleId(c.id);
      if (modId) {
        setTimeout(() => {
          void openModuleSmart(modId, {
            forceSeparate: true,
            fallbackInCurrentWindow: () => c.run(),
          });
        }, 0);
        return;
      }
    }
    setTimeout(() => c.run(), 0);
  };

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
      exec(results[sel], e.shiftKey);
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
        <div className="cmdk-foot muted">↑↓ Home/End wybór · ⏎ wykonaj · Shift+⏎ osobne okno · /fix zapisuje od razu · esc zamknij</div>
      </div>
    </div>
  );
}
