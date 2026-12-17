// JARVIS Omni-Owner v3.0 — strażnik wyjęcia nośnika USB.
// Okresowo sprawdza obecność markera `.jarvis-portable-root`. Po jego zniknięciu:
// stan UNPLUGGED → hooks.suspendWrites() → hooks.lockVault() → onUnplug().
// Strażnik NIGDY nie tworzy katalogów ani plików (ochrona przed pustym profilem na dysku hosta).

import fs from "node:fs";
import path from "node:path";
import { MARKER_FILE } from "./paths.mjs";

export const UNPLUG_STATES = Object.freeze({
  IDLE: "IDLE",
  ARMED: "ARMED",
  UNPLUGGED: "UNPLUGGED",
  MARKER_RETURNED: "MARKER_RETURNED",
});

function markerPresent(root) {
  try {
    return fs.statSync(path.join(root, MARKER_FILE)).isFile();
  } catch {
    return false;
  }
}

/**
 * @param {{ root: string, intervalMs?: number, onUnplug?: Function, onReturn?: Function,
 *           hooks?: { suspendWrites?: Function, lockVault?: Function } }} opts
 */
export function createUnplugGuard({ root, intervalMs = 2000, onUnplug, onReturn, hooks = {} } = {}) {
  if (!root) throw new Error("createUnplugGuard: brak root");
  let state = UNPLUG_STATES.IDLE;
  let timer = null;
  let running = null;
  let unpluggedAt = null;
  const errors = [];

  async function safeCall(name, fn, arg) {
    if (typeof fn !== "function") return;
    try {
      await fn(arg);
    } catch (err) {
      errors.push({ hook: name, message: String((err && err.message) || err).slice(0, 200), at: new Date().toISOString() });
    }
  }

  async function doCheck() {
    const present = markerPresent(root);
    if (present) {
      if (state === UNPLUG_STATES.IDLE) state = UNPLUG_STATES.ARMED;
      else if (state === UNPLUG_STATES.UNPLUGGED) {
        // Powrót markera NIE wznawia zapisów automatycznie — wymagane jawne rearm() po weryfikacji.
        state = UNPLUG_STATES.MARKER_RETURNED;
        await safeCall("onReturn", onReturn, { root, at: new Date().toISOString() });
      }
      return state;
    }
    if (state === UNPLUG_STATES.UNPLUGGED) return state;
    state = UNPLUG_STATES.UNPLUGGED;
    unpluggedAt = new Date().toISOString();
    // Kolejność ma znaczenie: najpierw wstrzymanie zapisów, potem zablokowanie sejfu.
    await safeCall("suspendWrites", hooks.suspendWrites);
    await safeCall("lockVault", hooks.lockVault);
    await safeCall("onUnplug", onUnplug, { root, at: unpluggedAt });
    return state;
  }

  /** Pojedyncze sprawdzenie (testowalne bez timera). Równoległe wywołania współdzielą jeden przebieg. */
  function check() {
    if (!running) {
      running = doCheck().finally(() => {
        running = null;
      });
    }
    return running;
  }

  function start() {
    if (timer) return;
    void check();
    timer = setInterval(() => void check(), Math.max(100, Number(intervalMs) || 2000));
    if (typeof timer.unref === "function") timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  /** Jawne uzbrojenie po powrocie nośnika (np. po ponownej weryfikacji dzierżawy). */
  function rearm() {
    if (!markerPresent(root)) return false;
    state = UNPLUG_STATES.ARMED;
    unpluggedAt = null;
    return true;
  }

  return {
    start,
    stop,
    check,
    rearm,
    get state() {
      return state;
    },
    get unpluggedAt() {
      return unpluggedAt;
    },
    get errors() {
      return errors.slice();
    },
  };
}
