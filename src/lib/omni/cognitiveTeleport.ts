/**
 * JARVIS 7.0 — Zamrażarka Stanu Umysłu (Cognitive Context Teleport)
 *
 * Atomowo zamraża i odtwarza kontekst projektu:
 * - ostatnia myśl i otwarte zadania,
 * - lista otwartych okien X11 (`listWindowsOnPc`),
 * - przywracanie fokusu/ułożenia pasujących okien przy odmrożeniu (`manageWindowOnPc`),
 * - trwałe przechowywanie w localStorage + ślad w `store.data.memory` (sync na Google Drive).
 *
 * 100% ES2019 safe (brak lookbehind, brak klas Unicode regex, brak replaceAll).
 */
import { listWindowsOnPc, manageWindowOnPc } from "../desktop";
import { store } from "../store";

export interface CognitiveWindowEntry {
  id: string;
  title: string;
}

export interface CognitiveSnapshot {
  slug: string;
  projectName: string;
  lastThought: string;
  activeModule: string;
  windows: CognitiveWindowEntry[];
  openTasks: string[];
  savedAt: string;
  savedAtMs: number;
}

const STORAGE_KEY = "jarvis.cognitiveTeleport.v1";
let memoryFallback: Record<string, CognitiveSnapshot> = {};

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && typeof localStorage.getItem === "function";
  } catch {
    return false;
  }
}

export function clearCognitiveSnapshotsForTests(): void {
  memoryFallback = {};
  try {
    if (hasLocalStorage()) localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function toSlug(name: string): string {
  const s = String(name || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "projekt";
}

function loadAllSnapshots(): Record<string, CognitiveSnapshot> {
  try {
    if (!hasLocalStorage()) return { ...memoryFallback };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...memoryFallback };
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, CognitiveSnapshot>) : { ...memoryFallback };
  } catch {
    return { ...memoryFallback };
  }
}

function saveAllSnapshots(map: Record<string, CognitiveSnapshot>): void {
  memoryFallback = { ...map };
  try {
    if (hasLocalStorage()) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    /* ignore */
  }
}

export function listCognitiveSnapshots(): CognitiveSnapshot[] {
  const map = loadAllSnapshots();
  return Object.keys(map)
    .map((k) => map[k])
    .filter(Boolean)
    .sort((a, b) => b.savedAtMs - a.savedAtMs);
}

export interface FreezeOptions {
  lastThought?: string;
  activeModule?: string;
  windowsOverride?: CognitiveWindowEntry[];
}

export async function freezeCognitiveContext(
  projectName: string,
  opts: FreezeOptions = {},
): Promise<{ ok: boolean; snapshot: CognitiveSnapshot; message: string }> {
  const cleanName = String(projectName || "Projekt").trim().slice(0, 80) || "Projekt";
  const slug = toSlug(cleanName);
  let windows: CognitiveWindowEntry[] = [];
  if (Array.isArray(opts.windowsOverride)) {
    windows = opts.windowsOverride.slice(0, 24);
  } else {
    try {
      const winRes = await listWindowsOnPc();
      if (winRes.ok && Array.isArray(winRes.windows)) {
        windows = winRes.windows.slice(0, 24).map((w) => ({ id: String(w.id), title: String(w.title || "") }));
      }
    } catch {
      /* headless / brak Electrona */
    }
  }

  const openTasks = (store.data.tasks || [])
    .filter((t) => !t.done)
    .slice(0, 8)
    .map((t) => String(t.title || "").trim())
    .filter(Boolean);

  const now = Date.now();
  const snapshot: CognitiveSnapshot = {
    slug,
    projectName: cleanName,
    lastThought: String(opts.lastThought || "Przerwano w trakcie pracy nad projektem.").trim().slice(0, 280),
    activeModule: String(opts.activeModule || "command-center").trim().slice(0, 60),
    windows,
    openTasks,
    savedAt: new Date(now).toISOString(),
    savedAtMs: now,
  };

  const all = loadAllSnapshots();
  all[slug] = snapshot;
  saveAllSnapshots(all);

  try {
    store.setData((d) => {
      d.memory = d.memory || [];
      const existing = d.memory.find((f) => f.key === `teleport_${slug}`);
      const val = `Zamrożony projekt „${cleanName}” (${windows.length} okien): ${snapshot.lastThought.slice(0, 140)}`;
      if (existing) {
        existing.value = val;
        existing.updatedAt = now;
      } else {
        d.memory.push({
          id: `tele_${now.toString(36)}`,
          key: `teleport_${slug}`,
          value: val,
          createdAt: now,
          updatedAt: now,
        });
      }
    });
  } catch {
    /* ignore */
  }

  return {
    ok: true,
    snapshot,
    message: `Zamrożono projekt „${cleanName}” (${windows.length} okien, ${openTasks.length} otwartych zadań). Powiedz „odmróź projekt ${cleanName}”, gdy zechcesz wrócić.`,
  };
}

export async function thawCognitiveContext(
  projectName: string,
  opts: { skipWindowFocus?: boolean } = {},
): Promise<{
  ok: boolean;
  snapshot: CognitiveSnapshot | null;
  focusedWindows: string[];
  message: string;
}> {
  const cleanName = String(projectName || "").trim();
  const slug = toSlug(cleanName);
  const all = loadAllSnapshots();
  let snap: CognitiveSnapshot | null = all[slug] || null;
  if (!snap) {
    const list = listCognitiveSnapshots();
    snap =
      list.find((s) => s.projectName.toLowerCase().indexOf(cleanName.toLowerCase()) >= 0) ||
      null;
  }
  if (!snap) {
    return {
      ok: false,
      snapshot: null,
      focusedWindows: [],
      message: `Nie znaleziono zamrożonego projektu „${cleanName || "?"}”. Dostępne: ${
        listCognitiveSnapshots()
          .map((s) => s.projectName)
          .join(", ") || "brak"
      }.`,
    };
  }

  const focusedWindows: string[] = [];
  if (!opts.skipWindowFocus && snap.windows.length > 0) {
    for (let i = 0; i < Math.min(3, snap.windows.length); i++) {
      const w = snap.windows[i];
      if (!w.title) continue;
      try {
        await manageWindowOnPc({ action: "focus", query: w.title.slice(0, 40) });
        focusedWindows.push(w.title);
      } catch {
        /* ignore */
      }
    }
  }

  const ageMin = Math.max(0, Math.round((Date.now() - snap.savedAtMs) / 60000));
  const ageStr = ageMin < 60 ? `${ageMin} min temu` : `${Math.round(ageMin / 60)} godz. temu`;
  return {
    ok: true,
    snapshot: snap,
    focusedWindows,
    message:
      `Odmrożono projekt „${snap.projectName}” (zapisano ${ageStr}). ` +
      `Ostatnia myśl: „${snap.lastThought}”. ` +
      `Przywrócono okien: ${focusedWindows.length}/${snap.windows.length}. ` +
      (snap.openTasks.length ? `Najbliższe zadania: ${snap.openTasks.slice(0, 3).join(", ")}.` : "Brak zaległych zadań."),
  };
}
