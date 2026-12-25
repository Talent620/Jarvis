// === Hook zarzadzania stanem Paska Paliwa (Quota HUD) i failoveru ===
// 100% ES2019 safe.

import { useCallback, useEffect, useState } from "react";
import {
  estimateForgePreFlight,
  fetchForgeQuotaHud,
  setForgeInfinityMode,
  toggleForgeProviderQuota,
  type ForgeInfinityMode,
  type ForgePreFlightEstimate,
  type ForgeQuotaHudSnapshot,
} from "../../lib/forgeQuotaClient";

export function formatLiveCountdownPl(resetAtIso: string | null | undefined, nowMs: number): string {
  if (!resetAtIso) return "—";
  const target = Date.parse(resetAtIso);
  if (!Number.isFinite(target)) return "—";
  const sec = Math.max(0, Math.ceil((target - nowMs) / 1000));
  if (sec <= 0) return "teraz";
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (days > 0) return `${days}d ${hours < 10 ? "0" : ""}${hours}h`;
  if (hours > 0) return `${hours < 10 ? "0" : ""}${hours}h ${mins < 10 ? "0" : ""}${mins}m`;
  if (mins > 0) return `${mins}m ${remSec < 10 ? "0" : ""}${remSec}s`;
  return `${remSec}s`;
}

export function useForgeQuotaHud({ connected, repoPath }: { connected: boolean; repoPath: string }) {
  const [hud, setHud] = useState<ForgeQuotaHudSnapshot | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [busyMode, setBusyMode] = useState<boolean>(false);
  const [preflight, setPreflight] = useState<ForgePreFlightEstimate | null>(null);
  const [calmBanner, setCalmBanner] = useState<string>("");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const refresh = useCallback(async () => {
    if (!connected) return;
    try {
      const snap = await fetchForgeQuotaHud(repoPath || undefined);
      setHud(snap);
      const cooldownCard = snap.providers.find((p) => p.cooldownRemainingSec > 0 && p.enabled);
      if (cooldownCard && snap.readyCount > 0) {
        setCalmBanner(
          `Automatyczny failover aktywny: ${cooldownCard.label} w oddechu ${cooldownCard.cooldownRemainingSec}s — misja biegnie dalej bez kosztu.`,
        );
      } else {
        setCalmBanner("");
      }
    } catch {
      /* serwer tymczasowo niedostepny — zachowaj poprzedni odczyt */
    }
  }, [connected, repoPath]);

  useEffect(() => {
    if (!connected) return;
    void refresh();
    const poll = window.setInterval(() => {
      void refresh();
    }, 10_000);
    return () => window.clearInterval(poll);
  }, [connected, refresh]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  const changeMode = useCallback(async (mode: ForgeInfinityMode) => {
    setBusyMode(true);
    try {
      const res = await setForgeInfinityMode(mode);
      if (res.ok) {
        await refresh();
      }
    } finally {
      setBusyMode(false);
    }
  }, [refresh]);

  const toggleProvider = useCallback(async (providerId: string, patch: { enabled?: boolean; pinned?: boolean }) => {
    await toggleForgeProviderQuota({ providerId, ...patch });
    await refresh();
  }, [refresh]);

  const runPreflight = useCallback(async (goal: string, targetFilesCount = 2) => {
    if (!connected) return;
    try {
      const est = await estimateForgePreFlight({
        goal,
        targetFilesCount,
        repoPath: repoPath || undefined,
      });
      setPreflight(est);
    } catch {
      setPreflight(null);
    }
  }, [connected, repoPath]);

  return {
    hud,
    nowMs,
    drawerOpen,
    setDrawerOpen,
    busyMode,
    preflight,
    calmBanner,
    refresh,
    changeMode,
    toggleProvider,
    runPreflight,
  };
}
