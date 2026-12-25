/**
 * JARVIS 7.0 — Kompilator Odruchów (Neuro-Plastyczność / Skill Compiler)
 *
 * Przenosi wielokrotnie powtarzane, zweryfikowane procedury z pamięci proceduralnej
 * (`uses >= 2`) do deterministycznych, lokalnych „odruchów” rejestrowanych jako
 * skill `jarvis-compiled-reflexes` w `src/lib/skills.ts`.
 *
 * 100% zgodność ES2019 (Chrome 79 / Samsung S9).
 */
import { listStoredProcedures } from "./procedureMemory";
import { registerSkill, unregisterSkill, type SkillTool } from "./skills";

export interface CompiledReflex {
  id: string;
  name: string;
  triggerPhrase: string;
  normalizedTrigger: string;
  steps: string[];
  uses: number;
  compiledAt: number;
  runsCount: number;
  savedTokensEstimate: number;
}

const STORAGE_KEY = "jarvis.compiledReflexes.v1";
const SKILL_ID = "jarvis-compiled-reflexes";
const memoryFallback = new Map<string, string>();

function readRaw(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(STORAGE_KEY) || "[]";
    }
  } catch {
    /* ignore */
  }
  return memoryFallback.get(STORAGE_KEY) || "[]";
}

function writeRaw(json: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, json);
      return;
    }
  } catch {
    /* ignore */
  }
  memoryFallback.set(STORAGE_KEY, json);
}

function normalizeTrigger(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toSafeToolSuffix(norm: string): string {
  const slug = norm.split(" ").filter(Boolean).slice(0, 4).join("_").replace(/[^a-z0-9_]/g, "");
  return (slug || "reflex").slice(0, 28);
}

function tokenize(norm: string): string[] {
  return norm.split(" ").filter((w) => w.length >= 3);
}

export function listCompiledReflexes(): CompiledReflex[] {
  try {
    const parsed = JSON.parse(readRaw());
    return Array.isArray(parsed) ? (parsed as CompiledReflex[]) : [];
  } catch {
    return [];
  }
}

export function clearCompiledReflexesForTests(): void {
  writeRaw("[]");
  try {
    unregisterSkill(SKILL_ID);
  } catch {
    /* ignore */
  }
}

function syncSkillRegistry(reflexes: CompiledReflex[]): void {
  try {
    if (!reflexes.length) {
      unregisterSkill(SKILL_ID);
      return;
    }
    const tools: SkillTool[] = [];
    for (let i = 0; i < Math.min(reflexes.length, 15); i++) {
      const r = reflexes[i];
      const toolName = `reflex_${toSafeToolSuffix(r.normalizedTrigger)}_${i + 1}`;
      tools.push({
        def: {
          name: toolName,
          description: `Skompilowany odruch lokalny: ${r.triggerPhrase} (${r.steps.length} kroków, 0 tokenów planowania).`,
          input_schema: { type: "object", properties: {} },
        },
        run: () => formatCompiledReflexPlan(r.id),
      });
    }
    registerSkill({
      id: SKILL_ID,
      title: "Skompilowane Odruchy (Skill Compiler)",
      version: "1.0.0",
      description: "Automatycznie skompilowane procedury powtarzane >= 2 razy.",
      tools,
    });
  } catch {
    /* może być wywołane w środowisku bez pełnej inicjalizacji rejestru */
  }
}

/** Zapisuje i rejestruje odruchy dla wszystkich zweryfikowanych procedur z `uses >= minUses`. */
export function compileEligibleProcedures(minUses = 2): { compiled: CompiledReflex[]; newlyCompiled: number; total: number } {
  const threshold = typeof minUses === "number" && minUses >= 1 ? Math.floor(minUses) : 2;
  const procs = listStoredProcedures().filter((p) => p.uses >= threshold && Array.isArray(p.steps) && p.steps.length > 0);
  const existing = listCompiledReflexes();
  const byNorm = new Map<string, CompiledReflex>();
  for (let i = 0; i < existing.length; i++) {
    byNorm.set(existing[i].normalizedTrigger, existing[i]);
  }

  let newlyCompiled = 0;
  const now = Date.now();
  for (let i = 0; i < procs.length; i++) {
    const p = procs[i];
    const norm = normalizeTrigger(p.normalizedGoal || p.goalSample);
    if (!norm) continue;
    const prev = byNorm.get(norm);
    const estTokens = Math.max(250, p.steps.length * 180);
    if (!prev) {
      byNorm.set(norm, {
        id: `ref_${now.toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        name: p.goalSample.slice(0, 64),
        triggerPhrase: p.goalSample,
        normalizedTrigger: norm,
        steps: [...p.steps],
        uses: p.uses,
        compiledAt: now,
        runsCount: 0,
        savedTokensEstimate: estTokens,
      });
      newlyCompiled += 1;
    } else if (p.steps.length > prev.steps.length || p.uses > prev.uses) {
      byNorm.set(norm, {
        ...prev,
        steps: [...p.steps],
        uses: p.uses,
        savedTokensEstimate: estTokens,
      });
    }
  }

  const all: CompiledReflex[] = [];
  byNorm.forEach((v) => all.push(v));
  all.sort((a, b) => b.uses - a.uses || b.compiledAt - a.compiledAt);
  const capped = all.slice(0, 30);
  writeRaw(JSON.stringify(capped));
  syncSkillRegistry(capped);
  return { compiled: capped, newlyCompiled, total: capped.length };
}

/** Znajduje skompilowany odruch pasujący do polecenia (dokładny trigger lub token overlap >= 0.75). */
export function findMatchingCompiledReflex(inputText: string): CompiledReflex | null {
  const norm = normalizeTrigger(inputText);
  if (!norm) return null;
  const list = listCompiledReflexes();
  if (!list.length) return null;

  for (let i = 0; i < list.length; i++) {
    if (list[i].normalizedTrigger === norm) return list[i];
  }

  const inTokens = tokenize(norm);
  if (!inTokens.length) return null;
  const inSet = new Set(inTokens);
  let best: CompiledReflex | null = null;
  let bestScore = 0;

  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const rTokens = tokenize(r.normalizedTrigger);
    if (!rTokens.length) continue;
    let hits = 0;
    const seen = new Set<string>();
    for (let j = 0; j < rTokens.length; j++) {
      const tok = rTokens[j];
      if (!seen.has(tok) && inSet.has(tok)) {
        seen.add(tok);
        hits += 1;
      }
    }
    const unionCount = new Set([...inTokens, ...rTokens]).size;
    const score = unionCount > 0 ? hits / unionCount : 0;
    if (score >= 0.75 && score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/** Oznacza uruchomienie odruchu i zwraca jego deterministyczny plan kroków. */
export function formatCompiledReflexPlan(idOrQuery: string): string {
  const list = listCompiledReflexes();
  const qNorm = normalizeTrigger(idOrQuery);
  const idx = list.findIndex((r) => r.id === idOrQuery || r.normalizedTrigger === qNorm || r.name.toLowerCase().indexOf(qNorm) >= 0);
  if (idx < 0) return `Nie znaleziono odruchu pasującego do „${idOrQuery}”.`;
  const rec = list[idx];
  list[idx] = { ...rec, runsCount: (rec.runsCount || 0) + 1 };
  writeRaw(JSON.stringify(list));
  const numbered = rec.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
  return `⚡ Odruch „${rec.name}” (0 tokenów planowania, uruchomień: ${list[idx].runsCount}):\n${numbered}`;
}

/** Usuwa skompilowany odruch po id lub nazwie/triggerze. */
export function deleteCompiledReflex(idOrQuery: string): boolean {
  const list = listCompiledReflexes();
  const qNorm = normalizeTrigger(idOrQuery);
  const next = list.filter(
    (r) =>
      r.id !== idOrQuery &&
      r.normalizedTrigger !== qNorm &&
      (!qNorm || r.name.toLowerCase().indexOf(qNorm) < 0),
  );
  if (next.length === list.length) return false;
  writeRaw(JSON.stringify(next));
  syncSkillRegistry(next);
  return true;
}
