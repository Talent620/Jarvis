// === ETAP 2: Adapter Jednej Pamieci Krola dla frontendu (5 warstw + ochrona przed awaria IndexedDB) ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero Unicode property escapes.

export type KingMemoryLayer = "facts" | "episodes" | "procedures" | "preferences" | "neg_knowledge";

export interface KingMemoryEntry {
  id: string;
  layer: KingMemoryLayer;
  topic: string;
  content: string;
  source: string;
  createdAt: string;
  updatedAt: string;
  confidence: number;
  privacyFlag: "local_only" | "cloud_safe";
  forever: boolean;
}

export interface SafeBrowserMemoryResult<T> {
  ok: boolean;
  source: "primary" | "fallback_localstorage" | "empty_safe";
  data: T;
  degradedReasonPl: string | null;
}

export async function safeReadBrowserMemorySnapshot<T>(
  primaryRead: () => Promise<T>,
  fallbackRead: () => T,
  emptyValue: T,
  timeoutMs = 150,
): Promise<SafeBrowserMemoryResult<T>> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const timed = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("IndexedDB timeout")), Math.max(20, timeoutMs));
    });
    const data = await Promise.race([primaryRead(), timed]);
    return { ok: true, source: "primary", data, degradedReasonPl: null };
  } catch {
    try {
      const fb = fallbackRead();
      return {
        ok: true,
        source: "fallback_localstorage",
        data: fb,
        degradedReasonPl: "Baza przeglądarki nie odpowiedziała — użyto bezpiecznej kopii lokalnej.",
      };
    } catch {
      return {
        ok: true,
        source: "empty_safe",
        data: emptyValue,
        degradedReasonPl: "Pamięć chwilowo niedostępna — kontynuuję w trybie bezpiecznym bez utraty pracy.",
      };
    }
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function projectKingMemoryViews(entries: KingMemoryEntry[]) {
  const safeList = Array.isArray(entries) ? entries : [];
  return {
    asCoreMemoryFacts: safeList.filter((e) => e.layer === "facts"),
    asEpisodicEntries: safeList.filter((e) => e.layer === "episodes"),
    asProcedures: safeList.filter((e) => e.layer === "procedures"),
    asBossPreferences: safeList.filter((e) => e.layer === "preferences"),
    asNegativeKnowledge: safeList.filter((e) => e.layer === "neg_knowledge"),
  };
}

export function filterEntriesForCloud(entries: KingMemoryEntry[], allowCloudExport: boolean): KingMemoryEntry[] {
  const safeList = Array.isArray(entries) ? entries : [];
  if (allowCloudExport) {
    return safeList.filter((e) => e.privacyFlag === "cloud_safe");
  }
  return safeList;
}
