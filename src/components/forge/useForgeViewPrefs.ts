// === Hook poziomow szczegolowosci UI, motywu jasny/ciemny i skrotow klawiaturowych ===
// 100% ES2019 safe.

import { useEffect } from "react";
import { usePersistentState } from "../../lib/workspaceState";
import type { ForgeUiVerbosity } from "../../lib/forgeQuotaClient";

export type ForgeThemeMode = "dark" | "light";

export function useForgeViewPrefs({ onToggleQuotaDrawer }: { onToggleQuotaDrawer?: () => void } = {}) {
  const [verbosity, setVerbosity] = usePersistentState<ForgeUiVerbosity>("forge", "uiVerbosity", "advanced");
  const [themeMode, setThemeMode] = usePersistentState<ForgeThemeMode>("forge", "uiThemeMode", "dark");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const k = String(e.key || "").toLowerCase();
      if (k === "1") {
        e.preventDefault();
        setVerbosity("basic");
      } else if (k === "2") {
        e.preventDefault();
        setVerbosity("advanced");
      } else if (k === "3") {
        e.preventDefault();
        setVerbosity("diagnostic");
      } else if (k === "q" && onToggleQuotaDrawer) {
        e.preventDefault();
        onToggleQuotaDrawer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setVerbosity, onToggleQuotaDrawer]);

  return {
    verbosity,
    setVerbosity,
    themeMode,
    setThemeMode,
  };
}
