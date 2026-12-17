/**
 * JARVIS OMNI-OWNER v3.2 — Podświetlacz Diff & SEARCH/REPLACE (Faza 4.4).
 * Obsługuje zarówno unified git diff (+, -, @@), jak i bloki SEARCH / REPLACE.
 * 100% ES2019 safe.
 */
import { useMemo } from "react";

export interface DiffStats {
  added: number;
  removed: number;
  searchBlocks: number;
}

export function computeDiffStats(source: string): DiffStats {
  const lines = String(source || "").split(/\r?\n/);
  let added = 0;
  let removed = 0;
  let searchBlocks = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.indexOf("<<<<<<< SEARCH") === 0) {
      searchBlocks += 1;
    } else if (line.indexOf("+") === 0 && line.indexOf("+++") !== 0) {
      added += 1;
    } else if (line.indexOf("-") === 0 && line.indexOf("---") !== 0) {
      removed += 1;
    }
  }
  return { added, removed, searchBlocks };
}

function classifyLine(line: string): string {
  if (
    line.indexOf("<<<<<<<") === 0 ||
    line.indexOf("=======") === 0 ||
    line.indexOf(">>>>>>>") === 0
  ) {
    return "is-marker";
  }
  if (line.indexOf("@@") === 0 || line.indexOf("diff ") === 0) {
    return "is-hunk";
  }
  if (line.indexOf("+") === 0 && line.indexOf("+++") !== 0) {
    return "is-add";
  }
  if (line.indexOf("-") === 0 && line.indexOf("---") !== 0) {
    return "is-del";
  }
  return "";
}

export default function DiffSyntaxView({
  content,
  emptyLabel = "Wybierz plik, ślad execution.jsonl lub okazję z Opportunity Deck.",
}: {
  content: string;
  emptyLabel?: string;
}) {
  const lines = useMemo(() => {
    const text = String(content || "").trimEnd();
    return text ? text.split(/\r?\n/) : [];
  }, [content]);

  if (lines.length === 0) {
    return (
      <p className="muted" style={{ fontSize: 12, margin: "6px 0" }}>
        {emptyLabel}
      </p>
    );
  }

  return (
    <pre className="ots-diff-viewer" data-testid="ots-diff-syntax-view">
      {lines.map((line, idx) => {
        const cls = classifyLine(line);
        return (
          <span key={`dl-${idx}`} className={`ots-diff-line${cls ? ` ${cls}` : ""}`}>
            {line || " "}
          </span>
        );
      })}
    </pre>
  );
}
