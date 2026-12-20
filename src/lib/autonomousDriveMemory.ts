/**
 * JARVIS 7.0 — Autonomiczny Mostek Pamięci na Google Drive (`JARVIS_Autonomous_Memory_Vault`).
 *
 * Utrzymuje dwukierunkową, bezstratną synchronizację pamięci długoterminowej, notatek, zadań,
 * projektów, dziennika, lekcji użytkownika oraz otwartych pętli między lokalnym `store` a Google Drive.
 * Zero kluczy API/tokenów w snapshotach — dodatkowo twarda redakcja w procesie głównym Electrona.
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind i bez klas Unicode regex.
 */
import { desktop, isDesktop } from "./desktop";
import { store } from "./store";

export interface DriveMemorySyncState {
  status: "idle" | "syncing" | "synced" | "offline" | "error";
  folderName: string;
  folderId: string | null;
  fileId: string | null;
  sqliteFileId: string | null;
  lastSyncedAt: number | null;
  recordsCount: number;
  lastError: string | null;
}

let state: DriveMemorySyncState = {
  status: "idle",
  folderName: "JARVIS_Autonomous_Memory_Vault",
  folderId: null,
  fileId: null,
  sqliteFileId: null,
  lastSyncedAt: null,
  recordsCount: 0,
  lastError: null,
};

const listeners = new Set<(s: DriveMemorySyncState) => void>();
let initialized = false;
let lastPushedFingerprint = "";
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribeStore: (() => void) | null = null;

function emit(): void {
  const snap = getDriveMemorySyncState();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* ignore */
    }
  }
}

export function getDriveMemorySyncState(): DriveMemorySyncState {
  return { ...state };
}

export function subscribeDriveMemorySync(fn: (s: DriveMemorySyncState) => void): () => void {
  listeners.add(fn);
  fn(getDriveMemorySyncState());
  return () => {
    listeners.delete(fn);
  };
}

function buildSnapshotPayload(): Record<string, unknown> {
  const d = store.data;
  const s = store.settings;
  return {
    memory: Array.isArray(d.memory) ? d.memory : [],
    notes: Array.isArray(d.notes) ? d.notes : [],
    tasks: Array.isArray(d.tasks) ? d.tasks : [],
    projects: Array.isArray(d.projects) ? d.projects : [],
    reminders: Array.isArray(d.reminders) ? d.reminders : [],
    journal: Array.isArray(d.journal) ? d.journal : [],
    leads: Array.isArray(d.leads) ? d.leads : [],
    world: d.world && typeof d.world === "object" ? d.world : {},
    user_lessons: Array.isArray(d.user_lessons) ? d.user_lessons : [],
    open_loops: Array.isArray(d.open_loops) ? d.open_loops : [],
    safePrefs: {
      theme: s.theme,
      provider: s.provider,
      model: s.model,
      colabTtsVoice: s.colabTtsVoice,
      autonomyProfile: s.autonomyProfile,
      cloudGpuWakePolicy: s.cloudGpuWakePolicy,
      adaptiveRouter: s.adaptiveRouter,
      freeMode: s.freeMode,
      liveVoiceBargeIn: s.liveVoiceBargeIn,
      voiceRate: s.voiceRate,
      warmth: s.warmth,
    },
  };
}

function computeFingerprint(payload: Record<string, unknown>): string {
  try {
    const json = JSON.stringify(payload);
    let h = 2166136261;
    for (let i = 0; i < json.length; i++) {
      h ^= json.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${json.length}:${(h >>> 0).toString(16)}`;
  } catch {
    return `${Date.now()}`;
  }
}

function mergeById<T extends { id?: string; updatedAt?: number; createdAt?: number }>(localList: T[], remoteList: T[]): { merged: T[]; added: number; updated: number } {
  const byId = new Map<string, T>();
  const order: string[] = [];
  let added = 0;
  let updated = 0;

  for (let i = 0; i < localList.length; i++) {
    const item = localList[i];
    const id = String(item && item.id ? item.id : `loc_${i}`);
    byId.set(id, item);
    order.push(id);
  }
  for (let j = 0; j < remoteList.length; j++) {
    const r = remoteList[j];
    if (!r || typeof r !== "object") continue;
    const id = String(r.id || "");
    if (!id) continue;
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, r);
      order.push(id);
      added += 1;
    } else {
      const lTs = Number(existing.updatedAt || existing.createdAt || 0);
      const rTs = Number(r.updatedAt || r.createdAt || 0);
      if (rTs > lTs) {
        byId.set(id, r);
        updated += 1;
      }
    }
  }
  return {
    merged: order.map((id) => byId.get(id)!).filter(Boolean),
    added,
    updated,
  };
}

export async function refreshDriveMemoryStatus(): Promise<DriveMemorySyncState> {
  const desk = desktop();
  if (!isDesktop() || !desk || typeof desk.gdriveMemorySync !== "function") {
    state = { ...state, status: "offline", lastError: "Synchronizacja Drive CLI działa w aplikacji desktopowej." };
    emit();
    return getDriveMemorySyncState();
  }
  try {
    const res = await desk.gdriveMemorySync({ action: "status" });
    if (res && res.ok) {
      state = {
        ...state,
        status: res.lastSyncedAt ? "synced" : "idle",
        folderName: res.folderName || state.folderName,
        folderId: res.folderId || null,
        fileId: res.fileId || null,
        sqliteFileId: res.sqliteFileId || null,
        lastSyncedAt: res.lastSyncedAt || null,
        recordsCount: Number(res.recordsCount || 0),
        lastError: null,
      };
    } else {
      state = { ...state, status: "error", lastError: res?.error || "Nie udało się połączyć z Dyskiem Google." };
    }
  } catch (err) {
    state = { ...state, status: "error", lastError: err instanceof Error ? err.message : String(err) };
  }
  emit();
  return getDriveMemorySyncState();
}

export async function pushMemoryToGoogleDriveNow(reason = "manual"): Promise<{ ok: boolean; message: string; folderId?: string | null; fileId?: string | null; recordsCount?: number }> {
  const desk = desktop();
  if (!isDesktop() || !desk || typeof desk.gdriveMemorySync !== "function") {
    return { ok: false, message: "Automatyczny zapis na Google Drive jest dostępny w wersji desktopowej JARVIS." };
  }
  const payload = buildSnapshotPayload();
  const fp = computeFingerprint(payload);
  state = { ...state, status: "syncing", lastError: null };
  emit();
  try {
    const res = await desk.gdriveMemorySync({ action: "push", snapshot: payload });
    if (res && res.ok) {
      lastPushedFingerprint = fp;
      state = {
        ...state,
        status: "synced",
        folderName: res.folderName || state.folderName,
        folderId: res.folderId || state.folderId,
        fileId: res.fileId || state.fileId,
        sqliteFileId: res.sqliteFileId || state.sqliteFileId,
        lastSyncedAt: res.syncedAt || Date.now(),
        recordsCount: Number(res.recordsCount || 0),
        lastError: null,
      };
      emit();
      return {
        ok: true,
        folderId: state.folderId,
        fileId: state.fileId,
        recordsCount: state.recordsCount,
        message: `Zapisano pamięć JARVIS-a na Dysku Google (${state.folderName}, ${state.recordsCount} rekordów, wyzwalacz: ${reason}).`,
      };
    }
    const errMsg = res?.error || "Błąd zapisu pamięci na Google Drive.";
    state = { ...state, status: "error", lastError: errMsg };
    emit();
    return { ok: false, message: errMsg };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    state = { ...state, status: "error", lastError: errMsg };
    emit();
    return { ok: false, message: errMsg };
  }
}

export async function pullAndMergeMemoryFromGoogleDrive(): Promise<{ ok: boolean; added: number; updated: number; message: string }> {
  const desk = desktop();
  if (!isDesktop() || !desk || typeof desk.gdriveMemorySync !== "function") {
    return { ok: false, added: 0, updated: 0, message: "Niedostępne poza desktopem." };
  }
  try {
    const res = await desk.gdriveMemorySync({ action: "pull" });
    if (!res || !res.ok) {
      return { ok: false, added: 0, updated: 0, message: res?.error || "Nie udało się pobrać pamięci z Drive." };
    }
    if (!res.found || !res.snapshot || typeof res.snapshot !== "object") {
      return { ok: true, added: 0, updated: 0, message: "Brak wcześniejszej kopii w chmurze — zostanie utworzona przy pierwszym zapisie." };
    }
    const snap = res.snapshot as Record<string, unknown>;
    let addedTotal = 0;
    let updatedTotal = 0;
    store.setData((d) => {
      const mMem = mergeById(d.memory || [], Array.isArray(snap.memory) ? (snap.memory as any[]) : []);
      d.memory = mMem.merged; addedTotal += mMem.added; updatedTotal += mMem.updated;

      const mNotes = mergeById(d.notes || [], Array.isArray(snap.notes) ? (snap.notes as any[]) : []);
      d.notes = mNotes.merged; addedTotal += mNotes.added; updatedTotal += mNotes.updated;

      const mTasks = mergeById(d.tasks || [], Array.isArray(snap.tasks) ? (snap.tasks as any[]) : []);
      d.tasks = mTasks.merged; addedTotal += mTasks.added; updatedTotal += mTasks.updated;

      const mProj = mergeById(d.projects || [], Array.isArray(snap.projects) ? (snap.projects as any[]) : []);
      d.projects = mProj.merged; addedTotal += mProj.added; updatedTotal += mProj.updated;

      const mRem = mergeById(d.reminders || [], Array.isArray(snap.reminders) ? (snap.reminders as any[]) : []);
      d.reminders = mRem.merged; addedTotal += mRem.added; updatedTotal += mRem.updated;

      const mJour = mergeById(d.journal || [], Array.isArray(snap.journal) ? (snap.journal as any[]) : []);
      d.journal = mJour.merged; addedTotal += mJour.added; updatedTotal += mJour.updated;

      const mLessons = mergeById(d.user_lessons || [], Array.isArray(snap.user_lessons) ? (snap.user_lessons as any[]) : []);
      d.user_lessons = mLessons.merged; addedTotal += mLessons.added; updatedTotal += mLessons.updated;

      const mLoops = mergeById(d.open_loops || [], Array.isArray(snap.open_loops) ? (snap.open_loops as any[]) : []);
      d.open_loops = mLoops.merged; addedTotal += mLoops.added; updatedTotal += mLoops.updated;
    });
    state = {
      ...state,
      status: "synced",
      folderName: res.folderName || state.folderName,
      folderId: res.folderId || state.folderId,
      fileId: res.fileId || state.fileId,
      lastError: null,
    };
    emit();
    return {
      ok: true,
      added: addedTotal,
      updated: updatedTotal,
      message: `Scalono pamięć z Dysku Google (+${addedTotal} nowych, ${updatedTotal} zaktualizowanych).`,
    };
  } catch (err) {
    return { ok: false, added: 0, updated: 0, message: err instanceof Error ? err.message : String(err) };
  }
}

function schedulePush(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    const fp = computeFingerprint(buildSnapshotPayload());
    if (fp === lastPushedFingerprint) return;
    void pushMemoryToGoogleDriveNow("auto-debounce");
  }, 35_000);
}

/** Inicjalizuje automatyczną synchronizację pamięci na Dysku Google (pull przy starcie + auto-push po zmianach). */
export function initAutonomousDriveMemorySync(): void {
  if (initialized) return;
  const desk = desktop();
  if (!isDesktop() || !desk || typeof desk.gdriveMemorySync !== "function") return;
  initialized = true;

  // Nieblokujący odczyt stanu + scalenie pamięci z Drive po starcie UI
  setTimeout(() => {
    void (async () => {
      await pullAndMergeMemoryFromGoogleDrive();
      const fp = computeFingerprint(buildSnapshotPayload());
      if (fp !== lastPushedFingerprint) {
        await pushMemoryToGoogleDriveNow("startup");
      }
    })();
  }, 4500);

  unsubscribeStore = store.subscribe(() => {
    const fp = computeFingerprint(buildSnapshotPayload());
    if (fp !== lastPushedFingerprint) {
      schedulePush();
    }
  });

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", () => {
      const fp = computeFingerprint(buildSnapshotPayload());
      if (fp !== lastPushedFingerprint) {
        void pushMemoryToGoogleDriveNow("beforeunload");
      }
    });
  }
}

export function resetDriveMemorySyncForTests(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = null;
  if (unsubscribeStore) unsubscribeStore();
  unsubscribeStore = null;
  initialized = false;
  lastPushedFingerprint = "";
  state = {
    status: "idle",
    folderName: "JARVIS_Autonomous_Memory_Vault",
    folderId: null,
    fileId: null,
    sqliteFileId: null,
    lastSyncedAt: null,
    recordsCount: 0,
    lastError: null,
  };
}
