/**
 * JARVIS 7.0 — Model 14 Obszarów Nawigacji (WorkspaceNav)
 *
 * Porządkuje wszystkie istniejące ekrany z centerModel.ts, navIntent.ts i App.tsx
 * w 14 logicznych obszarów docelowych. Obszary bez zaimplementowanego widoku
 * mają `available: false` i NIE są wyświetlane jako makiety w UI.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani metody at.
 */
import { SCREENS } from "./navIntent";

export interface WorkspaceAreaDef {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  screens: string[];
  available: boolean;
  plannedStage?: string;
}

export const WORKSPACE_AREAS: WorkspaceAreaDef[] = [
  {
    id: "overview",
    label: "Overview · Puls Dnia",
    shortLabel: "Overview",
    icon: "Activity",
    screens: ["growthDay", "soul"],
    available: true,
  },
  {
    id: "conversation",
    label: "Conversation · Live & Czat",
    shortLabel: "Rozmowa",
    icon: "Phone",
    screens: ["history", "recall", "transcribe", "translator"],
    available: true,
  },
  {
    id: "tasks",
    label: "Task Center · Autonomia",
    shortLabel: "Autonomia",
    icon: "Target",
    screens: ["goalStatus", "missionControl", "goal", "tasks", "projects", "flow", "journal", "cards"],
    available: true,
  },
  {
    id: "agents",
    label: "Agent Workspace",
    shortLabel: "Agenci",
    icon: "Bot",
    screens: ["agentWorkspace"],
    available: true,
  },
  {
    id: "skills",
    label: "Skills Manager",
    shortLabel: "Skille",
    icon: "Puzzle",
    screens: ["skillsManager"],
    available: true,
  },
  {
    id: "memory",
    label: "Memory Center",
    shortLabel: "Pamięć",
    icon: "Brain",
    screens: ["memory", "worldBrain", "mind", "galaxy", "profile"],
    available: true,
  },
  {
    id: "models",
    label: "Model Hub",
    shortLabel: "Modele",
    icon: "Sparkles",
    screens: ["costs"],
    available: true,
  },
  {
    id: "compute",
    label: "Compute & GPU Hub",
    shortLabel: "GPU Hub",
    icon: "Cpu",
    screens: ["cloud-control"],
    available: true,
  },
  {
    id: "browser",
    label: "Browser Operator",
    shortLabel: "Przeglądarka",
    icon: "Globe",
    screens: ["browserOperator"],
    available: true,
  },
  {
    id: "desktop",
    label: "Desktop Control",
    shortLabel: "Pulpit & Forge",
    icon: "Monitor",
    screens: ["aether", "command-center", "dual-cortex", "antigravity", "forge", "showcase", "boss", "command", "hud", "screen", "gadgets", "panels"],
    available: true,
  },
  {
    id: "electronics",
    label: "Electronic Lab",
    shortLabel: "Elektronika",
    icon: "Cpu",
    screens: ["electronicLab"],
    available: true,
  },
  {
    id: "iot",
    label: "IoT & 3D Print Hub",
    shortLabel: "IoT / 3D",
    icon: "Radio",
    screens: ["iotHub"],
    available: true,
  },
  {
    id: "business",
    label: "Business Center",
    shortLabel: "Biznes",
    icon: "Briefcase",
    screens: [
      "impuls",
      "web",
      "sales",
      "candidates",
      "finance",
      "money",
      "content",
      "ads",
      "brand",
      "mail",
      "sent",
      "studio",
      "bargain",
      "whereToBuy",
      "wheretobuy",
      "shoppingList",
      "shoppinglist",
    ],
    available: true,
  },
  {
    id: "security",
    label: "Security & Integrations",
    shortLabel: "System",
    icon: "ShieldCheck",
    screens: [
      "integrations",
      "portableProfile",
      "guardian",
      "settings",
      "status",
      "audit",
      "admin",
      "update",
      "notifications",
      "data",
      "help",
      "faq",
      "helpfaq",
      "more",
    ],
    available: true,
  },
];

const EXTRA_LABELS: Record<string, string> = {
  chat: "Czat główny",
  growthDay: "Puls Dnia",
  candidates: "Kandydaci leadów",
  "command-center": "Command Center 3.0",
  "cloud-control": "Compute & GPU Hub",
  audit: "Dziennik audytu",
  notifications: "Powiadomienia",
  help: "Pomoc",
  faq: "FAQ",
  helpfaq: "Pomoc i FAQ",
  panels: "Panele i kopie",
  more: "Wszystkie moduły",
  command: "Paleta poleceń",
  screen: "Podgląd ekranu",
  wheretobuy: "Gdzie kupić",
  shoppinglist: "Lista zakupów",
  data: "Dane i kopia",
  boss: "Tryb Szefa",
  hud: "HUD / Wizja",
};

export function availableWorkspaceAreas(): WorkspaceAreaDef[] {
  return WORKSPACE_AREAS.filter((a) => a.available);
}

export function areaOfScreen(screenId: string): WorkspaceAreaDef | undefined {
  const clean = String(screenId || "").trim();
  if (!clean) return undefined;
  return WORKSPACE_AREAS.find((a) => a.screens.indexOf(clean) >= 0);
}

export function screenLabel(screenId: string): string {
  const clean = String(screenId || "").trim();
  if (!clean) return "Czat główny";
  const fromExtra = EXTRA_LABELS[clean];
  if (fromExtra) return fromExtra;
  const found = SCREENS.find((s) => s.id === clean);
  if (found) return found.label;
  return clean;
}

export function breadcrumbsFor(screenId: string | null | undefined): string[] {
  if (!screenId) return ["JARVIS", "Czat główny"];
  const area = areaOfScreen(screenId);
  const label = screenLabel(screenId);
  if (!area) return ["JARVIS", label];
  return ["JARVIS", area.shortLabel, label];
}

export function allNavScreens(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < WORKSPACE_AREAS.length; i++) {
    const arr = WORKSPACE_AREAS[i].screens;
    for (let j = 0; j < arr.length; j++) {
      const id = arr[j];
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}
