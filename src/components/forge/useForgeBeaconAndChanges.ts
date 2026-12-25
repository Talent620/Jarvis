// === Hook stanu Forge Beacon, kart zmian (Poczekalnia), pamieci i testow 0 zl ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero Unicode property escapes.

import { useCallback, useEffect, useState } from "react";
import {
  applyForgeChangeCard,
  deleteForgeMemoryEntry,
  discardForgeChangeCard,
  fetchForgeBeaconStatus,
  fetchForgeChanges,
  listForgeMemoryEntries,
  pingAllForgeProvidersFree,
  resetForgeSafetyBreaker,
  revertForgeChangeCard,
  type ForgeBeaconStatus,
  type ForgeChangesSnapshot,
  type ForgeSecondBrainEntry,
} from "../../lib/forgeQuotaClient";

export function useForgeBeaconAndChanges({
  connected,
  repoPath,
  onNotice,
  onRefreshQuota,
}: {
  connected: boolean;
  repoPath: string;
  onNotice: (msg: string) => void;
  onRefreshQuota: () => void;
}) {
  const [beacon, setBeacon] = useState<ForgeBeaconStatus | null>(null);
  const [changesSnapshot, setChangesSnapshot] = useState<ForgeChangesSnapshot | null>(null);
  const [memoryEntries, setMemoryEntries] = useState<ForgeSecondBrainEntry[]>([]);
  const [pingResults, setPingResults] = useState<Array<{ id: string; label: string; ok: boolean; detailPl: string }>>([]);

  useEffect(() => {
    if (!connected) return;
    let alive = true;
    const pullBeaconAndChanges = () => {
      void fetchForgeBeaconStatus()
        .then((b) => { if (alive && b) setBeacon(b); })
        .catch(() => undefined);
      void fetchForgeChanges()
        .then((c) => { if (alive && c) setChangesSnapshot(c); })
        .catch(() => undefined);
    };
    pullBeaconAndChanges();
    void listForgeMemoryEntries({ repoPath: repoPath || undefined })
      .then((res) => { if (alive && res && Array.isArray(res.entries)) setMemoryEntries(res.entries); })
      .catch(() => undefined);
    const id = window.setInterval(pullBeaconAndChanges, 3500);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [connected, repoPath]);

  const refreshBeaconNow = useCallback(() => {
    void fetchForgeBeaconStatus()
      .then((b) => { if (b) setBeacon(b); })
      .catch(() => undefined);
  }, []);

  const handleApplyChangeCard = useCallback(async (taskId: string) => {
    try {
      const res = await applyForgeChangeCard(taskId);
      if (res.changes) setChangesSnapshot(res.changes);
      onNotice(res.ok ? "Zmiana została wgrana do repozytorium." : (res.error || "Nie udało się wgrać zmiany."));
      refreshBeaconNow();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Nie udało się wgrać zmiany.");
    }
  }, [onNotice, refreshBeaconNow]);

  const handleDiscardChangeCard = useCallback(async (taskId: string) => {
    try {
      const res = await discardForgeChangeCard(taskId);
      if (res.changes) setChangesSnapshot(res.changes);
      onNotice(res.ok ? "Zmiana została odrzucona i usunięta z Poczekalni." : (res.error || "Nie udało się odrzucić zmiany."));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Nie udało się odrzucić zmiany.");
    }
  }, [onNotice]);

  const handleRevertChangeCard = useCallback(async (taskId: string, sha: string | null) => {
    try {
      const res = await revertForgeChangeCard(taskId, sha);
      if (res.changes) setChangesSnapshot(res.changes);
      onNotice(res.ok ? "Cofnięto tę zmianę bezpiecznie." : (res.error || "Nie udało się cofnąć zmiany."));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Nie udało się cofnąć zmiany.");
    }
  }, [onNotice]);

  const handlePingAllFree = useCallback(async () => {
    try {
      const res = await pingAllForgeProvidersFree();
      if (res && Array.isArray(res.results)) {
        setPingResults(res.results);
        onNotice(`Sprawdzono ${res.results.length} darmowych połączeń (0,00 zł).`);
      }
      onRefreshQuota();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Test połączeń nie powiódł się.");
    }
  }, [onNotice, onRefreshQuota]);

  const handleResetSafetyBreaker = useCallback(async () => {
    try {
      const res = await resetForgeSafetyBreaker();
      if (res.ok) {
        onNotice("Bezpiecznik zresetowany — możesz wznowić pracę kolejki.");
        refreshBeaconNow();
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Nie udało się zresetować bezpiecznika.");
    }
  }, [onNotice, refreshBeaconNow]);

  const handleDeleteMemoryEntry = useCallback(async (id: string) => {
    try {
      const res = await deleteForgeMemoryEntry(id, repoPath || undefined);
      if (res.ok) {
        setMemoryEntries((prev) => prev.filter((item) => item.id !== id));
        onNotice("Wpis usunięty z lokalnej pamięci projektu.");
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Nie udało się usunąć wpisu pamięci.");
    }
  }, [onNotice, repoPath]);

  return {
    beacon,
    changesSnapshot,
    memoryEntries,
    pingResults,
    refreshBeaconNow,
    handleApplyChangeCard,
    handleDiscardChangeCard,
    handleRevertChangeCard,
    handlePingAllFree,
    handleResetSafetyBreaker,
    handleDeleteMemoryEntry,
  };
}
