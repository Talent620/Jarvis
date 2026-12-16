# JARVIS 7.0 — Architektura Global Workspace Shell (Iteracja 2 · P1)

## 1. Zakres i status komponentów P1

| Element | Plik | Status | Uwagi / Integracja |
|---|---|---|---|
| **Tokeny `--oss-*`** | `src/styles/tokens.css` | `IMPLEMENTED` / `TESTED` | Zaimportowany w `src/main.tsx` przed `index.css`; wariant jasny `body.theme-light` |
| **WorkspaceStateStore** | `src/lib/workspaceState.ts` | `IMPLEMENTED` / `TESTED` | `jarvis.workspace.v1`, debounce zapisu `400 ms` (ochrona USB 3.0), `usePersistentState`, `usePaneSizes`, `dirty`, `scroll`, `recents`, `favorites` |
| **WorkspaceNav (14 obszarów)** | `src/lib/workspaceNav.ts` | `IMPLEMENTED` / `TESTED` | Pokrywa 100% ID z `CENTER_GROUPS` i `navIntent.SCREENS` bez duplikatów; wszystkie 14 obszarów aktywne (`available: true`) |
| **Unified Capability Gateway** | `src/lib/capabilityGateway.ts` | `IMPLEMENTED` / `TESTED` | 6 poziomów `GatewayRiskLevel`, blokada `FINANCIAL`/`DESTRUCTIVE`/`requiresApproval` bez zgody, audyt (200 wpisów), `nav.open:*`, `live.toggle`, `agents.*`, `browser.*`, `iot.*`, `printer3d.*`, `impuls.*` |
| **Panel Resizable & Layout** | `src/components/workspace/ResizablePane.tsx`, `WorkspaceLayout.tsx` | `IMPLEMENTED` / `TESTED` | `role="separator"`, klawiatura + pointer capture rAF, szuflady `< 1366 px` / `< 1100 px`, `contain: layout paint` |
| **Global Module Header & Statusbar** | `src/components/workspace/WorkspaceBreadcrumbs.tsx`, `WorkspaceStatusBar.tsx` | `IMPLEMENTED` | Ścieżka nawigacji, `Wstecz`, ulubione, status zapisu, stan mózgu AI, `GPU MANUAL`, faza Live, sterta UI JS |
| **Tryb `body.ows-shell`** | `src/App.tsx`, `src/styles/index.css` | `IMPLEMENTED` / `TESTED` | Aktywny `>= 1120 px`; pełny obszar między `CommandRail` a paskami; małe dialogi zachowane przez `data-dialog="true"` |
| **Trwałość stanu modułów** | `WebStudio.tsx`, `SalesCrm.tsx`, `ImpulsCenter.tsx`, `ForgeWorkspace.tsx`, `GoalStatusPanel.tsx`, `AgentWorkspace.tsx`, `SkillsManagerWorkspace.tsx`, `BrowserOperatorWorkspace.tsx`, `ElectronicLabWorkspace.tsx`, `IotAndPrintWorkspace.tsx` | `IMPLEMENTED` | Przełączenie zakładki/modułu zachowuje szkice, aktywne taby, pozycję przewijania (`useScrollMemory`) i status `dirty` |
| **Zgrupowany `CommandRail`** | `src/components/CommandRail.tsx` | `IMPLEMENTED` | Dynamiczne sekcje `ULUBIONE` i `OSTATNIE` + logiczne grupy z zachowaniem wszystkich bramek `runGuarded` |
| **Obszary P3–P6 (Etapy P3–P6)** | `agents`, `skills`, `browser`, `electronics`, `iot`, `business` (`ImpulsCenter`) | `IMPLEMENTED` / `TESTED` | Wszystkie 6 domen w pełnowymiarowych `WorkspaceLayout`, spięte z `CapabilityGateway` i `LiveDock` |

---

## 2. Kontrakty międzywarstwowe (zamrożone na P2–P7)

### 2.1. `WorkspaceStateStore` (`src/lib/workspaceState.ts`)
- `usePersistentState<T>(moduleId, key, initial)` — drop-in zamiennik `useState` utrwalający stan w pamięci i `localStorage["jarvis.workspace.v1"]` z debouncem 400 ms.
- `usePaneSizes(moduleId, defaults)` — wymiary `{ left, right, bottom, leftCollapsed, rightCollapsed, bottomCollapsed }` klamrowane przez `clampPane()`.
- `setDirty(moduleId, boolean)` / `isDirty(moduleId)` / `anyDirty()` — z podpiętym `beforeunload` i ostrzeżeniem toast przy opuszczeniu brudnego modułu.
- `recordVisit(screenId)`, `listRecents(limit)`, `toggleFavorite(screenId)`, `listFavorites()`, `saveScroll/readScroll(moduleId)`.

### 2.2. `WorkspaceLayout` (`src/components/workspace/WorkspaceLayout.tsx`)
- Props: `{ moduleId, title, subtitle?, breadcrumbs?, saveStatus?, toolbar?, left?, right?, bottom?, leftLabel?, rightLabel?, bottomLabel?, defaultPanes?, children }`.
- Nie używa klasy `.sheet` (pełna zgodność ze strażnikami `modalMigrationGuard` i `sheetFocusTrapAndToast`).
- Pierwsze produkcyjne użycie w P1: wnętrze `GoalStatusPanel.tsx` (`Centrum Autonomii` + prawy panel `AutonomousTasksSection`).

### 2.3. `Unified Capability Gateway` (`src/lib/capabilityGateway.ts`)
- `GatewayRiskLevel`: `"READ" | "LOCAL_REVERSIBLE" | "SYSTEM" | "EXTERNAL" | "FINANCIAL" | "DESTRUCTIVE"`.
- Narzędzie `open_screen` (`src/lib/tools.ts`) oraz paleta `Ctrl+K` i UI nawigują przez wspólną szynę `nav.open:<screenId>` z logowaniem `origin: "ui" | "palette" | "chat" | "voice"`.
