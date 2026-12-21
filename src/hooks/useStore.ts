import { useRef, useSyncExternalStore } from "react";
import { store } from "../lib/store";
import type { AppData, Settings } from "../types";

export interface StoreState {
  data: AppData;
  settings: Settings;
}

const subscribeStore = (cb: () => void) => store.subscribe(cb);
const getStoreVersion = () => store.version;
const hasOwn = Object.prototype.hasOwnProperty;

function isPlainObject(v: object): boolean {
  const proto = Object.getPrototypeOf(v);
  return proto === null || proto === Object.prototype;
}

// Re-renderuje komponent przy każdej zmianie magazynu (dane + ustawienia).
// Snapshotem jest licznik wersji, bo dane mutowane są w miejscu.
export function useStore(): StoreState {
  useSyncExternalStore(subscribeStore, getStoreVersion, getStoreVersion);
  return { data: store.data, settings: store.settings };
}

/**
 * Pure: zwróć poprzedni snapshot (stabilna referencja), gdy wartość się NIE zmieniła wg `isEqual`,
 * albo nowy. Kluczowe dla useSyncExternalStore: getSnapshot MUSI zwracać stabilną referencję, gdy
 * nic się nie zmieniło — inaczej selektory zwracające obiekty/tablice powodują pętlę re-renderów.
 */
export function nextSnapshot<T>(prev: { value: T } | null, next: T, isEqual: (a: T, b: T) => boolean): { value: T } {
  if (prev && isEqual(prev.value, next)) return prev;
  return { value: next };
}

/** Pure: płytkie porównanie tablic i prostych obiektów (do selektorów zwracających złożone wartości). */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (hasOwn.call(a, i) !== hasOwn.call(b, i) || !Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    if (!hasOwn.call(recB, k) || !Object.is(recA[k], recB[k])) return false;
  }
  return true;
}

/**
 * Subskrypcja do PLASTERKA stanu — komponent re-renderuje się TYLKO, gdy wybrana wartość się
 * zmieni (wg `isEqual`, domyślnie Object.is). Mniej re-renderów niż globalne `useStore()`.
 *
 * UWAGA: kolekcje i elementy `store.data.*` są mutowane W MIEJSCU, więc selektor musi zwracać
 * niemutowalne wartości pochodne (prymitywy, krotki prymitywów lub świeże projekcje pól z `shallowEqual`),
 * a NIE surowe referencje do `store.data.*` ani ich mutowanych elementów.
 */
export function useStoreSelector<T>(
  selector: (state: StoreState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const cacheRef = useRef<{
    version: number;
    selector: (state: StoreState) => T;
    isEqual: (a: T, b: T) => boolean;
    snap: { value: T };
  } | null>(null);

  const getSnapshot = (): T => {
    const ver = store.version;
    const cur = cacheRef.current;
    if (cur && cur.version === ver && cur.selector === selector && cur.isEqual === isEqual) {
      return cur.snap.value;
    }
    const nextVal = selector({ data: store.data, settings: store.settings });
    const snap = nextSnapshot(cur ? cur.snap : null, nextVal, isEqual);
    cacheRef.current = { version: ver, selector, isEqual, snap };
    return snap.value;
  };

  return useSyncExternalStore(subscribeStore, getSnapshot, getSnapshot);
}
