/**
 * JARVIS Omni-Owner v3.2 — Context Snapshot Ring Buffer (Faza 2).
 *
 * Przechowuje w RAM pierścieniowy bufor ostatnich 25 błędów konsoli/IPC, aktywny widok UI
 * oraz metadane gita, zasilając błyskawiczną komendę `/fix` (< 50 ms) bez czekania na LLM.
 * 100% ES2019.
 */

export interface ContextSnapshot {
  capturedAt: string;
  activeView: string;
  gitBranch: string;
  commitSha: string;
  recentErrors: string[];
}

export interface LocalFixEntry {
  id: string;
  title: string;
  description: string;
  status: "TODO" | "IN_WORKTREE" | "READY_TO_APPLY" | "VERIFIED";
  snapshot: ContextSnapshot;
  createdAt: string;
}

const MAX_ERROR_RING = 25;
const LOCAL_BACKLOG_KEY = "jarvis.forgeBacklogCache.v1";

const errorRing: string[] = [];
let activeView = "chat";
let gitBranch = "feat/jarvis-omni-owner-v3";
let commitSha = "HEAD";

export function setContextSnapshotMeta(meta: { activeView?: string; gitBranch?: string; commitSha?: string }): void {
  if (typeof meta.activeView === "string" && meta.activeView.trim()) activeView = meta.activeView.trim();
  if (typeof meta.gitBranch === "string" && meta.gitBranch.trim()) gitBranch = meta.gitBranch.trim();
  if (typeof meta.commitSha === "string" && meta.commitSha.trim()) commitSha = meta.commitSha.trim();
}

export function pushContextErrorLine(line: string): void {
  const clean = String(line || "").replace(/\s+/g, " ").trim().slice(0, 280);
  if (!clean) return;
  errorRing.push(clean);
  if (errorRing.length > MAX_ERROR_RING) {
    errorRing.splice(0, errorRing.length - MAX_ERROR_RING);
  }
}

export function captureContextSnapshot(): ContextSnapshot {
  return {
    capturedAt: new Date().toISOString(),
    activeView,
    gitBranch,
    commitSha,
    recentErrors: errorRing.slice(-MAX_ERROR_RING),
  };
}

export function listCachedFixes(): LocalFixEntry[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(LOCAL_BACKLOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedFix(description: string, snapshot = captureContextSnapshot()): LocalFixEntry {
  const clean = String(description || "").trim();
  const entry: LocalFixEntry = {
    id: "fix-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
    title: clean.slice(0, 96),
    description: clean,
    status: "TODO",
    snapshot,
    createdAt: new Date().toISOString(),
  };
  try {
    if (typeof localStorage !== "undefined") {
      const cur = listCachedFixes();
      const next = [entry, ...cur].slice(0, 100);
      localStorage.setItem(LOCAL_BACKLOG_KEY, JSON.stringify(next));
    }
  } catch {
    /* ignoruj brak storage */
  }
  return entry;
}

export function resetContextSnapshotForTests(): void {
  errorRing.length = 0;
  activeView = "chat";
  gitBranch = "feat/jarvis-omni-owner-v3";
  commitSha = "HEAD";
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(LOCAL_BACKLOG_KEY);
  } catch {
    /* ignoruj */
  }
}
