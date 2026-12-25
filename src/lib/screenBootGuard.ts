// === ETAP 1: Ochrona startu dynamicznych ekranow (Start bez wpadek) ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero Unicode property escapes.

export interface ScreenBootReport {
  ok: boolean;
  checkedCount: number;
  failedScreens: string[];
  recoveryAction: "none" | "rollback_staging" | "single_reload" | "manual_rebuild";
  messagePl: string;
}

const RELOAD_GUARD_KEY = "jarvis.screenBoot.singleReloadDone.v1";
let memoryReloadDone = false;

function safeSessionGet(key: string): string | null {
  try {
    if (typeof sessionStorage !== "undefined") return sessionStorage.getItem(key);
  } catch {
    // ignore storage errors in restricted contexts
  }
  return memoryReloadDone && key === RELOAD_GUARD_KEY ? "1" : null;
}

function safeSessionSet(key: string, val: string): void {
  if (key === RELOAD_GUARD_KEY && val === "1") memoryReloadDone = true;
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, val);
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function buildChunkRecoveryPlanPl(
  failedScreens: string[],
  opts?: { hasRollbackBridge?: boolean; reloadAlreadyAttempted?: boolean },
): { recoveryAction: "none" | "rollback_staging" | "single_reload" | "manual_rebuild"; messagePl: string } {
  if (!failedScreens.length) {
    return { recoveryAction: "none", messagePl: "Wszystkie ekrany załadowane poprawnie." };
  }
  const listText = failedScreens.slice(0, 4).join(", ");
  if (opts?.hasRollbackBridge) {
    return {
      recoveryAction: "rollback_staging",
      messagePl: `Nie udało się załadować ekranów (${listText}). Przywracam ostatnią działającą wersję aplikacji.`,
    };
  }
  if (!opts?.reloadAlreadyAttempted) {
    return {
      recoveryAction: "single_reload",
      messagePl: `Wykryto nieaktualny pakiet ekranów (${listText}). Wykonuję jednorazowe odświeżenie aplikacji.`,
    };
  }
  return {
    recoveryAction: "manual_rebuild",
    messagePl: `Ekrany (${listText}) nadal nie chcą się wczytać. Uruchom przebudowę (npm run build) albo cofnij ostatnią aktualizację.`,
  };
}

export async function verifyDynamicScreensBoot(
  loaders: Record<string, () => Promise<unknown>>,
  opts?: {
    onFailure?: (failed: string[]) => void;
    requestRollbackStaging?: () => Promise<boolean>;
    triggerReload?: () => void;
  },
): Promise<ScreenBootReport> {
  const names = Object.keys(loaders || {});
  const failedScreens: string[] = [];

  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    try {
      await loaders[name]();
    } catch {
      failedScreens.push(name);
    }
  }

  if (failedScreens.length === 0) {
    return {
      ok: true,
      checkedCount: names.length,
      failedScreens: [],
      recoveryAction: "none",
      messagePl: "Wszystkie ekrany załadowane poprawnie.",
    };
  }

  if (opts?.onFailure) opts.onFailure(failedScreens);

  const hasRollback = typeof opts?.requestRollbackStaging === "function";
  const alreadyReloaded = safeSessionGet(RELOAD_GUARD_KEY) === "1";
  const plan = buildChunkRecoveryPlanPl(failedScreens, {
    hasRollbackBridge: hasRollback,
    reloadAlreadyAttempted: alreadyReloaded,
  });

  if (plan.recoveryAction === "rollback_staging" && opts?.requestRollbackStaging) {
    try {
      await opts.requestRollbackStaging();
    } catch {
      // keep diagnostic message
    }
  } else if (plan.recoveryAction === "single_reload") {
    safeSessionSet(RELOAD_GUARD_KEY, "1");
    if (opts?.triggerReload) opts.triggerReload();
  }

  return {
    ok: false,
    checkedCount: names.length,
    failedScreens,
    recoveryAction: plan.recoveryAction,
    messagePl: plan.messagePl,
  };
}
