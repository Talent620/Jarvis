import { useEffect, useRef } from "react";

type EscapeEntry = { current: () => void };

const escapeStack: EscapeEntry[] = [];
let listenerAttached = false;

function handleGlobalEscape(e: KeyboardEvent): void {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  top.current();
}

function attachIfNeeded(): void {
  if (listenerAttached || typeof window === "undefined") return;
  listenerAttached = true;
  window.addEventListener("keydown", handleGlobalEscape);
}

function detachIfEmpty(): void {
  if (!listenerAttached || escapeStack.length > 0 || typeof window === "undefined") return;
  listenerAttached = false;
  window.removeEventListener("keydown", handleGlobalEscape);
}

/**
 * Zamykanie paneli klawiszem Escape w porządku LIFO (stos warstw):
 * naciśnięcie Escape zamyka wyłącznie najwyżej położony modal/arkusz (np. PromptModal, Zgoda, ⌘K, FAQ),
 * nie zamykając jednocześnie ekranu pod spodem.
 */
export function useEscape(onClose: () => void, enabled = true): void {
  const cbRef = useRef(onClose);
  cbRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    const entry: EscapeEntry = cbRef;
    escapeStack.push(entry);
    attachIfNeeded();
    return () => {
      const idx = escapeStack.lastIndexOf(entry);
      if (idx >= 0) escapeStack.splice(idx, 1);
      detachIfEmpty();
    };
  }, [enabled]);
}
