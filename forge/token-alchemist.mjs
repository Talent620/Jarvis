/**
 * JARVIS FORGE — Project Omega 2147: Deterministyczny Token Alchemist (0 tokenów LLM).
 *
 * Zamiast wymyślać niezmierzone "% oszczędności", każda funkcja zwraca rzeczywisty
 * pomiar znaków przed/po (`rawChars`, `outputChars`, `savedCharsMeasured`).
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { extractSymbolsAndImports } from "./repo-intel.mjs";
import { assertSafeRepoFile, assertSafeRepoTarget, insideRoot, redactSecrets } from "./security.mjs";

const AST_CACHE_MAX = 160;
const astCache = new Map(); // `${absPath}|${mtimeMs}|${size}` -> { symbols, imports, lineCount }

function getCachedOutline(absPath, relPath, content) {
  let key = null;
  try {
    const st = fs.statSync(absPath);
    key = `${absPath}|${st.mtimeMs}|${st.size}`;
    const hit = astCache.get(key);
    if (hit) {
      astCache.delete(key);
      astCache.set(key, hit);
      return hit;
    }
  } catch { /* ignore */ }
  const outline = extractSymbolsAndImports(relPath, content);
  if (key) {
    if (astCache.size >= AST_CACHE_MAX) {
      const oldest = astCache.keys().next().value;
      if (oldest) astCache.delete(oldest);
    }
    astCache.set(key, outline);
  }
  return outline;
}

/**
 * Wytnij wyłącznie zarys AST i wycinek kodu wokół symbolu lub zapytania zamiast całego pliku.
 * Używa `/usr/bin/rg` jeśli dostępny dla dużych plików, z deterministycznym fallbackiem JS.
 */
export function extractSymbolSlice(repoRoot, relPath, symbolOrQuery = "", { contextLines = 30, maxChars = 4000 } = {}) {
  const root = path.resolve(repoRoot);
  const abs = insideRoot(root, relPath);
  const rel = path.relative(root, abs).split(path.sep).join("/");
  assertSafeRepoFile(rel, "read");
  assertSafeRepoTarget(root, abs, "read");
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { ok: false, error: `Plik "${rel}" nie istnieje.`, rawChars: 0, outputChars: 0, savedCharsMeasured: 0 };
  }
  const fullText = fs.readFileSync(abs, "utf8");
  const rawChars = fullText.length;
  const lines = fullText.split(/\r?\n/);
  const outline = getCachedOutline(abs, rel, fullText);
  const q = String(symbolOrQuery || "").trim();

  let targetLine = null;
  if (q) {
    const symMatch = outline.symbols.find((s) => s.name.toLowerCase() === q.toLowerCase())
      || outline.symbols.find((s) => s.name.toLowerCase().includes(q.toLowerCase()));
    if (symMatch) {
      targetLine = symMatch.line;
    } else if (fs.existsSync("/usr/bin/rg")) {
      const rg = spawnSync("/usr/bin/rg", ["-n", "-F", "-m", "1", q, abs], { encoding: "utf8", timeout: 1500 });
      if (rg.status === 0 && rg.stdout) {
        const m = String(rg.stdout).match(/^(\d+):/);
        if (m) targetLine = Number(m[1]);
      }
    }
    if (targetLine === null) {
      const qLow = q.toLowerCase();
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(qLow)) {
          targetLine = i + 1;
          break;
        }
      }
    }
  }

  let body;
  if (targetLine !== null) {
    const start = Math.max(1, targetLine - Math.min(12, Math.floor(contextLines * 0.35)));
    const end = Math.min(lines.length, start + contextLines);
    const slice = lines.slice(start - 1, end).map((ln, idx) => `${start + idx}: ${ln}`).join("\n");
    const symHeader = outline.symbols.slice(0, 20).map((s) => `${s.kind}:${s.name}@${s.line}`).join(", ");
    body = `// [AST OUTLINE: ${rel} (${lines.length} linii) | ${symHeader || "brak symboli"}]\n${slice}`;
  } else {
    const symHeader = outline.symbols.slice(0, 40).map((s) => `  L${s.line} ${s.kind} ${s.name}`).join("\n");
    const head = lines.slice(0, 40).map((ln, idx) => `${idx + 1}: ${ln}`).join("\n");
    body = `// [AST MAPA: ${rel} (${lines.length} linii)]\n${symHeader ? `${symHeader}\n---\n` : ""}${head}`;
  }

  const clean = redactSecrets(body).text.slice(0, maxChars);
  return {
    ok: true,
    path: rel,
    targetLine,
    symbolCount: outline.symbols.length,
    content: clean,
    rawChars,
    outputChars: clean.length,
    savedCharsMeasured: Math.max(0, rawChars - clean.length),
  };
}

/**
 * Skompresuj unified diff: usuwa niezmienione linie kontekstu, zachowuje nagłówki plików, hunków `@@` i linie `+/-`.
 */
export function compressUnifiedDiff(diffText, maxChars = 4500) {
  const raw = String(diffText || "");
  const rawChars = raw.length;
  if (rawChars <= maxChars && rawChars <= 1600) {
    return { diff: raw, rawChars, outputChars: rawChars, savedCharsMeasured: 0 };
  }
  const lines = raw.split(/\r?\n/);
  const kept = [];
  let skippedContext = 0;
  const flushSkipped = () => {
    if (skippedContext > 0) {
      kept.push(`  ... [${skippedContext} niezmienionych linii pominięto]`);
      skippedContext = 0;
    }
  };
  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i];
    if (ln.startsWith("---") || ln.startsWith("+++") || ln.startsWith("@@") || ln.startsWith("diff ") || ln.startsWith("+") || ln.startsWith("-")) {
      flushSkipped();
      kept.push(ln);
    } else if (ln.trim()) {
      skippedContext += 1;
    }
  }
  flushSkipped();
  const compact = kept.join("\n").slice(0, maxChars);
  return {
    diff: compact,
    rawChars,
    outputChars: compact.length,
    savedCharsMeasured: Math.max(0, rawChars - compact.length),
  };
}

/**
 * Dynamiczny dobór schematów narzędzi / skilli MCP zależnie od fazy i celu zadania.
 * Zwraca dokładnie zmierzony spadek rozmiaru schematów JSON wysyłanych w prompcie.
 */
export function selectRelevantToolSchemas(goal = "", phase = "executing", allSchemas = []) {
  const list = Array.isArray(allSchemas) ? allSchemas : [];
  const rawSchemaChars = JSON.stringify(list).length;
  if (phase === "reviewing" || phase === "planning") {
    return {
      schemas: [],
      rawSchemaChars,
      selectedSchemaChars: 2,
      savedCharsMeasured: Math.max(0, rawSchemaChars - 2),
      reason: `faza "${phase}" nie wymaga narzędzi zapisu`,
    };
  }
  const g = String(goal || "").toLowerCase();
  const isReadOnly = /(tylko przeczytaj|analizuj|wyjaśnij|wyjasnij|przejrzyj|code review|read[-_\s]?only|audyt)/.test(g)
    && !/(napraw|zmień|zmien|dodaj|utwórz|utworz|usuń|usun|napisz|wdroż|wdroz|zaktualizuj)/.test(g);

  const selected = isReadOnly
    ? list.filter((t) => ["repo_map", "list_files", "read_file", "search_code", "git_diff", "finish_task"].includes(t?.name))
    : list;

  const finalSchemas = selected.length > 0 ? selected : list;
  const selectedSchemaChars = JSON.stringify(finalSchemas).length;
  return {
    schemas: finalSchemas,
    rawSchemaChars,
    selectedSchemaChars,
    savedCharsMeasured: Math.max(0, rawSchemaChars - selectedSchemaChars),
    reason: isReadOnly ? "zadanie tylko do odczytu — wyłączono narzędzia zapisu" : "pełny zestaw narzędzi wykonawczych",
  };
}
