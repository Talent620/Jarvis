/**
 * JARVIS 7.0 — Żywy Radar Wiedzy o Komputerze, Nowych Instalacji i Danych PC (`pcKnowledgeRadar.ts`).
 *
 * Buforuje synchronicznie skrót aplikacji i projektów użytkownika dla promptu Live/Czatu,
 * nasłuchuje zdarzeń nowo zainstalowanych programów i automatycznie zapisuje je do pamięci.
 * 100% ES2019 safe — bez lookbehind i bez klas Unicode w regexach.
 */
import { desktop, isDesktop } from "./desktop";
import { store } from "./store";
import { toast } from "./toast";

export interface PcRadarApp {
  id: string;
  name: string;
  englishName: string;
  exec: string;
  comment: string;
  categories: string[];
  source: string;
}

export interface PcRadarScanResult {
  ok: boolean;
  scannedAt: number;
  totalApps: number;
  apps: PcRadarApp[];
  newlyInstalledApps: PcRadarApp[];
  recentPackages: Array<{ at: string; pkg: string; version: string }>;
  workspace: {
    folders: Record<string, Array<{ name: string; kind: string; size: number; modifiedAt: number }>>;
    gitRepos: Array<{ name: string; path: string }>;
  };
  summary: string;
  error?: string;
}

let cachedScan: PcRadarScanResult | null = null;
let recentNewAppNames: string[] = [];
let initialized = false;

export function getCachedPcRadarScan(): PcRadarScanResult | null {
  return cachedScan;
}

/** Zwraca zwarty, synchroniczny skrót wiedzy o komputerze do promptu Gemini Live / ConversationLoop. */
export function getCachedPcRadarPromptSummary(maxChars = 320): string {
  if (!cachedScan || !cachedScan.ok) return "";
  const parts: string[] = [];
  parts.push(`Programy na PC (${cachedScan.totalApps})`);
  const topSample = cachedScan.apps
    .filter((a) => !/python|xdg|mime|help/i.test(a.name))
    .slice(0, 14)
    .map((a) => a.name);
  if (topSample.length) parts.push(`m.in.: ${topSample.join(", ")}`);
  if (recentNewAppNames.length) {
    parts.push(`Nowo zainstalowane: ${recentNewAppNames.slice(0, 5).join(", ")}`);
  }
  if (cachedScan.workspace?.gitRepos?.length) {
    parts.push(`Projekty Git: ${cachedScan.workspace.gitRepos.map((r) => r.name).slice(0, 6).join(", ")}`);
  }
  const folderNames = Object.keys(cachedScan.workspace?.folders || {});
  if (folderNames.length) {
    const highlights: string[] = [];
    for (let i = 0; i < folderNames.length && highlights.length < 2; i++) {
      const fn = folderNames[i];
      const files = (cachedScan.workspace.folders[fn] || []).slice(0, 3).map((x) => x.name);
      if (files.length) highlights.push(`${fn}: ${files.join(", ")}`);
    }
    if (highlights.length) parts.push(highlights.join(" | "));
  }
  const joined = parts.join(" · ");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
}

function recordNewAppsInMemory(apps: PcRadarApp[]): void {
  if (!apps.length) return;
  const names = apps.map((a) => a.name).filter(Boolean);
  for (const n of names) {
    if (recentNewAppNames.indexOf(n) === -1) recentNewAppNames.unshift(n);
  }
  recentNewAppNames = recentNewAppNames.slice(0, 12);
  try {
    const now = Date.now();
    const label = names.slice(0, 6).join(", ");
    store.setData((d) => {
      d.memory = d.memory || [];
      const key = "nowe_aplikacje_pc";
      const val = `Wykryto nowo zainstalowane programy: ${label} (${new Date(now).toLocaleDateString("pl-PL")}).`;
      const existing = d.memory.find((f) => f.key === key && f.value === val);
      if (!existing) {
        d.memory.push({
          id: `radar_${now.toString(36)}`,
          key,
          value: val,
          createdAt: now,
          updatedAt: now,
        });
      }
    });
  } catch {
    /* ignore */
  }
  try {
    toast(`🆕 Wykryłem nowo zainstalowany program: ${names.slice(0, 4).join(", ")} — już mogę go uruchamiać!`);
  } catch {
    /* ignore */
  }
}

export async function refreshPcKnowledgeRadar(forceRescan = false): Promise<PcRadarScanResult | null> {
  const desk = desktop();
  if (!isDesktop() || !desk || typeof desk.pcRadarScan !== "function") return null;
  try {
    const res = await desk.pcRadarScan({ force: forceRescan });
    if (res && res.ok) {
      cachedScan = res;
      if (Array.isArray(res.newlyInstalledApps) && res.newlyInstalledApps.length > 0) {
        recordNewAppsInMemory(res.newlyInstalledApps);
      }
      return res;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function initPcKnowledgeRadar(): void {
  if (initialized) return;
  const desk = desktop();
  if (!isDesktop() || !desk || typeof desk.pcRadarScan !== "function") return;
  initialized = true;

  if (typeof desk.onNewAppsDetected === "function") {
    desk.onNewAppsDetected((apps) => {
      if (Array.isArray(apps) && apps.length > 0) {
        recordNewAppsInMemory(apps);
        void refreshPcKnowledgeRadar(true);
      }
    });
  }

  setTimeout(() => {
    void refreshPcKnowledgeRadar(false);
  }, 2200);
}

export function resetPcKnowledgeRadarForTests(): void {
  cachedScan = null;
  recentNewAppNames = [];
  initialized = false;
}
