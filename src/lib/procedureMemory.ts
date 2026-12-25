/**
 * JARVIS 7.0 — Pamięć Proceduralna (Learning Loop)
 *
 * Zapamiętuje WYŁĄCZNIE sprawdzone, w pełni ukończone procedury wieloetapowe
 * (bez błędnych lub urwanych przebiegów) i dostarcza sprawdzone wskazówki
 * przy podobnych przyszłych celach.
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind, bez klas Unicode regex, bez replaceAll ani metody at.
 */
import type { MultiStepRunSnapshot } from "./multiStepEngine";

export interface StoredProcedure {
  id: string;
  normalizedGoal: string;
  goalSample: string;
  steps: string[];
  recoverySteps: string[];
  uses: number;
  updatedAt: number;
}

const STORAGE_KEY = "jarvis.procedures.v1";
const MAX_PROCEDURES = 40;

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

function normalizeText(raw: string): string {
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

function tokenize(norm: string): string[] {
  return norm.split(" ").filter((w) => w.length >= 3);
}

export function listStoredProcedures(): StoredProcedure[] {
  try {
    const parsed = JSON.parse(readRaw());
    return Array.isArray(parsed) ? (parsed as StoredProcedure[]) : [];
  } catch {
    return [];
  }
}

export function clearProceduresForTests(): void {
  writeRaw("[]");
}

/**
 * Zapisuje procedurę WYŁĄCZNIE wtedy, gdy zadanie zakończyło się w pełni (`completed`)
 * i każdy krok zakończył się statusem `done` lub `retried`.
 */
export function recordProcedureFromRun(run: MultiStepRunSnapshot): StoredProcedure | null {
  if (!run || run.phase !== "completed" || !run.steps.length) return null;
  const allVerified = run.steps.every((s) => s.status === "done" || s.status === "retried");
  if (!allVerified) return null;

  const normalizedGoal = normalizeText(run.goal);
  if (!normalizedGoal) return null;

  const steps = run.steps.map((s) => s.title.trim()).filter(Boolean);
  const recoverySteps = run.steps
    .filter((s) => s.status === "retried" || Boolean(s.recoveryNote))
    .map((s) => `${s.title}: ${s.recoveryNote || "poprawiono"}`);

  const list = listStoredProcedures();
  const existingIdx = list.findIndex((p) => p.normalizedGoal === normalizedGoal);
  const now = Date.now();
  let saved: StoredProcedure;

  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    saved = {
      ...prev,
      steps,
      recoverySteps,
      uses: prev.uses + 1,
      updatedAt: now,
    };
    list.splice(existingIdx, 1);
  } else {
    saved = {
      id: `proc_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      normalizedGoal,
      goalSample: run.goal.slice(0, 140),
      steps,
      recoverySteps,
      uses: 1,
      updatedAt: now,
    };
  }

  const nextList = [saved, ...list].slice(0, MAX_PROCEDURES);
  writeRaw(JSON.stringify(nextList));
  if (saved.uses >= 2) {
    void import("./skillCompiler")
      .then((m) => { m.compileEligibleProcedures(2); })
      .catch(() => { /* ignore */ });
  }
  return saved;
}

/**
 * Szuka sprawdzonej procedury o nakładaniu się tokenów >= 0.6.
 * Zwraca gotową wskazówkę do promptu planisty lub null.
 */
export function findSimilarProcedure(goal: string): string | null {
  const norm = normalizeText(goal);
  const targetTokens = tokenize(norm);
  if (!targetTokens.length) return null;

  const targetSet = new Set(targetTokens);
  const list = listStoredProcedures();
  let best: StoredProcedure | null = null;
  let bestScore = 0;

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const itemTokens = tokenize(item.normalizedGoal);
    if (!itemTokens.length) continue;

    let inter = 0;
    const seen = new Set<string>();
    for (let j = 0; j < itemTokens.length; j++) {
      const tok = itemTokens[j];
      if (!seen.has(tok) && targetSet.has(tok)) {
        seen.add(tok);
        inter++;
      }
    }
    const unionCount = new Set([...targetTokens, ...itemTokens]).size;
    const jaccard = unionCount > 0 ? inter / unionCount : 0;
    if (jaccard >= 0.6 && jaccard > bestScore) {
      bestScore = jaccard;
      best = item;
    }
  }

  if (!best) return null;
  const stepLines = best.steps.map((st, idx) => `${idx + 1}. ${st}`).join(" | ");
  const recNote = best.recoverySteps.length ? ` Uwagi po korektach: ${best.recoverySteps.join("; ")}` : "";
  return `Sprawdzona wcześniej procedura (${best.uses}×): ${stepLines}.${recNote}`;
}
