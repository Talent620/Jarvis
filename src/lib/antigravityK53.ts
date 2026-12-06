/**
 * Antigravity K53 — warstwa klienta UI i narzędzi JARVIS-a (100% ES2019 / Chrome 79 safe).
 * Umożliwia uruchamianie Google Antigravity CLI wewnątrz JARVIS-a na ASUS K53TK (QEMU + limit RAM)
 * oraz podpięcie mostka MCP `jarvis-laptop`, dzięki któremu Antigravity może sterować laptopem.
 */
import {
  configureAntigravityLaptopMcp,
  getAntigravityK53Status,
  isDesktop,
  runAntigravityK53,
  setupAntigravityK53,
  stopAntigravityK53,
  subscribeAntigravityK53Exit,
  subscribeAntigravityK53Output,
  type AntigravityK53RunResult,
  type AntigravityK53Status,
} from "./desktop";

export {
  configureAntigravityLaptopMcp,
  getAntigravityK53Status,
  runAntigravityK53,
  setupAntigravityK53,
  stopAntigravityK53,
  subscribeAntigravityK53Exit,
  subscribeAntigravityK53Output,
  type AntigravityK53RunResult,
  type AntigravityK53Status,
};

export interface LaptopPromptPreset {
  id: string;
  label: string;
  prompt: string;
}

export const ANTIGRAVITY_LAPTOP_PRESETS: LaptopPromptPreset[] = [
  {
    id: "diag",
    label: "Diagnoza laptopa",
    prompt: "Użyj narzędzi MCP jarvis-laptop (laptop_diagnose oraz laptop_system_stats) i podaj zwięzły raport stanu laptopa, audio, dysku i RAM.",
  },
  {
    id: "windows",
    label: "Lista okien",
    prompt: "Użyj laptop_windows_list i wypisz wszystkie aktualnie otwarte okna na pulpicie.",
  },
  {
    id: "firefox",
    label: "Otwórz Firefox",
    prompt: "Użyj laptop_launch_app z app='firefox', a potem potwierdź czy okno pojawiło się w laptop_windows_list.",
  },
  {
    id: "mute",
    label: "Wycisz dźwięk",
    prompt: "Użyj laptop_volume z action='mute', aby wyciszyć dźwięk laptopa i potwierdź wynik.",
  },
];

export function formatAntigravityStatusText(status: AntigravityK53Status | null): string {
  if (!isDesktop() || !status) {
    return "Antigravity K53 działa w aplikacji JARVIS na komputerze Ubuntu/Linux (w tym ASUS K53TK z QEMU).";
  }
  if (!status.ok && status.error) {
    return "Błąd odczytu statusu Antigravity K53: " + status.error;
  }
  const missing = status.hardware.missingAgyFlags.length
    ? status.hardware.missingAgyFlags.join(", ")
    : "brak (natywne CPU)";
  const lines = [
    "CPU: " + status.hardware.modelName + " (" + status.hardware.cores + " rdzeni), brakujące flagi: " + missing,
    "RAM: " + status.memory.availableMB + " MB wolne / " + status.memory.totalMB + " MB total" + (status.memory.isLowMemory4GB ? " [tryb 4 GB RAM]" : ""),
    "QEMU: " + (status.qemuPath || "BRAK"),
    "Antigravity (`agy`): " + (status.agy.installed ? (status.agy.agyPath || "zainstalowany") + (status.agy.wrapped ? " [WRAPPER K53 AKTYWNY]" : status.agy.isElf ? " [SUROWY ELF — WYMAGA NAPRAWY]" : "") : "NIEZAINSTALOWANY"),
    "Sterowanie laptopem MCP (`jarvis-laptop`): " + (status.mcp.mcpConfigured ? "PODŁĄCZONE" : "NIEPODŁĄCZONE"),
    "Gotowość K53: " + (status.k53Ready ? "TAK" : "NIE") + " · Sterowanie laptopem: " + (status.canControlLaptop ? "AKTYWNE" : "WYMAGA KONFIGURACJI"),
  ];
  if (status.issues.length) {
    lines.push("Wykryte braki: " + status.issues.join(" | "));
  }
  return lines.join("\n");
}
