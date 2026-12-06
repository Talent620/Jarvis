// Sterowanie celami autonomicznymi: pauza na granicy kroków + twarde przerwanie (STOP / AbortSignal).
interface ActiveGoal {
  pause: boolean;
  stopped: boolean;
  controller: AbortController | null;
}

const active = new Map<string, ActiveGoal>();

export function beginGoalRun(id: string): {
  shouldStop: () => boolean;
  wasStopped: () => boolean;
  signal?: AbortSignal;
  finish: () => void;
} {
  if (active.has(id)) throw new Error("Ten cel jest już wykonywany.");
  const state: ActiveGoal = {
    pause: false,
    stopped: false,
    controller: typeof AbortController !== "undefined" ? new AbortController() : null,
  };
  active.set(id, state);
  return {
    shouldStop: () => state.pause || state.stopped,
    wasStopped: () => state.stopped,
    signal: state.controller?.signal,
    finish: () => {
      if (active.get(id) === state) active.delete(id);
    },
  };
}

export function requestGoalPause(id: string): boolean {
  const state = active.get(id);
  if (!state) return false;
  state.pause = true;
  return true;
}

/** Twarde zatrzymanie celu (przerywa także trwające wywołanie narzędzia przez AbortSignal). */
export function requestGoalStop(id: string): boolean {
  const state = active.get(id);
  if (!state) return false;
  state.pause = true;
  state.stopped = true;
  state.controller?.abort();
  return true;
}

export function isGoalRunning(id: string): boolean {
  return active.has(id);
}

/** Synchronicznie zatrzymaj wszystkie aktywne cele (globalny Kill-Switch: STOP / Ctrl+Alt+X). */
export function stopAllGoals(): number {
  let count = 0;
  for (const state of active.values()) {
    if (!state.pause || !state.stopped) {
      state.pause = true;
      state.stopped = true;
      state.controller?.abort();
      count += 1;
    }
  }
  return count;
}

export const stopAllGoalRuns = stopAllGoals;

export function getActiveGoalIds(): string[] {
  return [...active.keys()];
}
