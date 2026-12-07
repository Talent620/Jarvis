/**
 * JARVIS DUAL-CORTEX — Punkt wejścia integrujący sterownik Ubuntu, most Android, stan współdzielony i pętlę egzekucji.
 */
import { createUbuntuDriver } from "./ubuntu-driver.mjs";
import { createAndroidBridge, parseAndroidUiAutomatorXml } from "./android-bridge.mjs";
import { createWorldStateStore, resolveDeicticIntent, extractContextUrlOrTarget } from "./world-state.mjs";
import { createDualCortexExecutor } from "./executor.mjs";

export { parseAndroidUiAutomatorXml, resolveDeicticIntent, extractContextUrlOrTarget };

export function createDualCortexEngine({ repoRoot, toolBridge, basePort = 3230, ubuntuDeps = {}, androidDeps = {} } = {}) {
  const ubuntuDriver = createUbuntuDriver({ repoRoot, ...ubuntuDeps });
  const androidBridge = createAndroidBridge(androidDeps);
  const worldState = createWorldStateStore({ ubuntuDriver, androidBridge, repoRoot });
  const executor = createDualCortexExecutor({ ubuntuDriver, androidBridge, worldState, toolBridge, basePort });

  return {
    ubuntuDriver,
    androidBridge,
    worldState,
    executor,
    tryHandleVoiceTurn: executor.tryHandleVoiceTurn,
    refreshSnapshot: worldState.refreshSnapshot,
    getSnapshot: worldState.getSnapshot,
  };
}
