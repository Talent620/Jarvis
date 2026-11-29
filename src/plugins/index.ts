import { loadPlugins } from "./PluginRegistry";
import pomodoroPlugin from "./examples/pomodoro.plugin";
import checklistsPlugin from "./examples/checklists.plugin";
import bioRhythmPlugin from "./examples/bio_rhythm.plugin";

// Manifest wtyczek: instalacja = dopisz import + pozycję na liście.
// Szczegóły i pełne API: PLUGIN_API.md w katalogu głównym projektu.
export function initPlugins(): void {
  loadPlugins([pomodoroPlugin, checklistsPlugin, bioRhythmPlugin]);
}
