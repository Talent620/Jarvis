# JARVIS 7.0 — Inwentarz UI i Architektury (`JARVIS_UI_INVENTORY.md`)

Data audytu: **2026-12-21**  
Repozytorium: `/home/ubuntu/Jarvis-latest`  
Aktywna gałąź Git: `feat/jarvis-sovereign-nexus-v5`  
Punkt bazowy (`HEAD`): `de2980f` (`feat(forge): JARVIS Forge 10.0 — katalog 11 modeli, Auto-Router zlozonosci, playbook SWE 2026, Live Voice i ksiega nr 9`)

## 1. Stan początkowy projektu (Etap 0 — Pre-flight)

- Niezatwierdzone pliki użytkownika zachowane bez zmian: `android/app/capacitor.build.gradle`, `android/capacitor.settings.gradle`.
- Niezatwierdzone zmiany z wcześniejszego etapu **Forge Sovereign Matrix Workbench** zachowane i rozbudowane: `electron/main.cjs`, `electron/preload.cjs`, `src/components/ForgeWorkspace.tsx`, `src/components/forge/*`, `src/styles/forgeMatrixFoundry.css`, `tests/jarvisForgeSovereignWorkbench.test.ts`.
- Środowisko uruchomieniowe: Ubuntu 24.04 Linux (`DISPLAY=:0`, `XAUTHORITY=/tmp/xauth_NQdmvQ`), Electron (uruchamiany przez `/home/ubuntu/.local/bin/jarvis-start` z profilem `software` dla Intel HD Graphics 2500), Node.js, Vite 5.4.21, TypeScript, Vitest 2.1.9, ESLint, Google Chrome (`/usr/bin/google-chrome`).
- Zabezpieczenie repozytorium: **nie wykonano** `git reset --hard`, `git clean`, `git commit` ani `git push`.
- Usługa głosowa: `jarvis-live.service` (`active`, port `:3230`).

## 2. Architektura okien (Multi-Window)

| Okno / Hash | Host React | Plik rejestracji | Rozmiar startowy (min) | Tryb |
| --- | --- | --- | --- | --- |
| Okno główne (`""`) | `src/App.tsx` | `electron/main.cjs` (`createWindow`) | z `window-state.json` (`380×560`) | `main` |
| Forge (`#forge`) | `src/components/ForgeWorkspace.tsx` | `electron/main.cjs` + `electron/window-registry.cjs` | `1520×940` (`1080×680`) | `standalone` |
| Neural Preview (`#neural`) | `src/components/jarvis-ui/NeuralInterface.tsx` | `src/main.tsx` | opt-in | `preview` |
| Moduły (`#module/<id>`) | `src/components/ModuleWindowHost.tsx` | `electron/window-registry.cjs` | per moduł (np. `1380×880`) | `module` |

### Obsługiwane moduły w `WindowRegistry` (31 pozycji + aliasy)

`forge`, `history` (alias: `conversation`), `recall`, `mind`, `worldBrain` (`world-brain`), `memory`, `goalStatus` (`goal-status`), `agentWorkspace` (`agent-workspace`), `browserOperator` (`desktop-operator`), `electronicLab` (`electronic-lab`), `iotHub` (`iot-hub`), `tasks`, `projects`, `growthDay` (`pulse`, `daily-pulse`), `flow`, `audit`, `sales` (`crm`), `finance`, `impuls`, `web`, `integrations`, `skillsManager` (`skills-manager`), `portableProfile` (`portable-profile`), `guardian` (`diagnostics`), `command-center`, `cloud-control` (`gpu`, `gpu-hub`), `missionControl` (`mission-control`), `costs`, `settings`, `aether`, `showcase`.

## 3. Mapa głównych ekranów i komponentów (`src/components/`)

| Kategoria nawigacji | Moduł (`id`) | Komponent główny | Usługi / Store | Okno osobne | Status implementacji |
| --- | --- | --- | --- | :---: | --- |
| ROZMOWA | `chat` | `Conversation.tsx` + `Composer.tsx` | `store.ts`, `brain.ts`, `tools.ts` | NIE (główne) | `WORKING` |
| ROZMOWA | `live` | `LiveOverlay.tsx` + `LiveDock.tsx` | `conversationSession.ts`, `jarvisLiveClient.ts` | NIE (overlay/dock) | `WORKING` |
| ROZMOWA | `history` | `ChatHistory.tsx` | `chats.ts`, `store.ts` | TAK | `WORKING` |
| ROZMOWA | `recall` | `Recall.tsx` | `recall.ts`, `rag.ts` | TAK | `WORKING` |
| INTELIGENCJA | `goalStatus` | `GoalStatusPanel.tsx` | `autonomousTasks.ts`, `goalControl.ts` | TAK | `WORKING` |
| INTELIGENCJA | `agentWorkspace` | `AgentWorkspace.tsx` | `agentTeams.ts` | TAK | `WORKING` |
| INTELIGENCJA | `memory` | `MemoryCenter.tsx` | `store.ts` (IDB `memory`) | TAK | `WORKING` |
| INTELIGENCJA | `worldBrain` | `WorldBrainWorkspace.tsx` | `omniClient.ts` (`omni-bridge.cjs`) | TAK | `WORKING` (w przeglądarce: brak mostu Electron) |
| INTELIGENCJA | `aether` | `AetherOmniverseWorkspace.tsx` | `aether/*` | TAK | `WORKING` |
| INTELIGENCJA | `galaxy` | `NeuralGalaxy.tsx` | `store.ts` (Split-View) | Split-View | `WORKING` |
| INTELIGENCJA | `mind` | `Mind.tsx` | `store.ts`, `coreMemory.ts` | TAK | `WORKING` |
| DESKTOP OPERATOR | `foveated` | `OmniPilotHud.tsx` / `HudVision.tsx` | `desktop.ts` (`foveated-crop.cjs`) | Akcja AR | `NEEDS VERIFICATION` (sprzęt X11) |
| DESKTOP OPERATOR | `browserOperator` | `BrowserOperatorWorkspace.tsx` | `browser-operator.cjs` | TAK | `WORKING` |
| DESKTOP OPERATOR | `forge` | `ForgeWorkspace.tsx` + `src/components/forge/*` | `forgeClient.ts`, `forge/server.mjs` | TAK (`#forge`) | `WORKING` |
| DESKTOP OPERATOR | `hud` | `HudVision.tsx` | `desktop.ts` | Overlay | `NEEDS VERIFICATION` (kamera) |
| DESKTOP OPERATOR | `electronicLab` | `ElectronicLabWorkspace.tsx` | `electronicLab.ts` | TAK | `WORKING` |
| DESKTOP OPERATOR | `iotHub` | `IotAndPrintWorkspace.tsx` | `iotHub.ts`, `printer3dManager.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `tasks` | `TaskHub.tsx` | `store.ts`, `workspaceState.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `projects` | `Projects.tsx` | `store.ts`, `workspaceState.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `pulse` (`growthDay`) | `GrowthDayPanel.tsx` | `store.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `flow` | `FlowCockpit.tsx` | `flowEngine.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `audit` | `AuditLog.tsx` | `store.ts`, `capabilityGateway.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `sales` (`crm`) | `SalesCrm.tsx` | `store.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `finance` | `FinancialDashboard.tsx` | `finance.ts`, `store.ts` | TAK | `WORKING` |
| ZADANIA I BIZNES | `impuls` | `ImpulsCenter.tsx` | `impulsManager.ts`, `impuls-bridge.cjs` | TAK | `WORKING` |
| ZADANIA I BIZNES | `web` | `WebStudio.tsx` | `webgen.ts`, `site-os/server.mjs` | TAK | `WORKING` |
| INTEGRACJE | `integrations` | `IntegrationsHub.tsx` | `autoBootConnect.ts`, `desktop.ts` | TAK | `WORKING` |
| INTEGRACJE | `skillsManager` | `SkillsManagerWorkspace.tsx` | `skillsManager.ts`, `systemMcp.ts` | TAK | `WORKING` |
| INTEGRACJE | `gpu` (`cloud-control`) | `ArturCloudControl.tsx` | `colabConnect.ts`, `modalControl.ts` | TAK | `WORKING` (polityka `GPU MANUAL`) |
| INTEGRACJE | `portableProfile` | `PortableProfileCenter.tsx` | `portable-host.cjs` | TAK | `WORKING` |
| CENTRUM SYSTEMU | `command-center` | `JarvisCommandCenter.tsx` | `engineManager.ts`, `autonomousSupervisor.ts` | TAK | `WORKING` |
| CENTRUM SYSTEMU | `missionControl` | `MissionControlWorkspace.tsx` | `omniClient.ts` | TAK | `WORKING` |
| CENTRUM SYSTEMU | `guardian` | `Guardian.tsx` | `healthCheck.ts`, `selfHeal.ts` | TAK | `WORKING` |
| CENTRUM SYSTEMU | `costs` | `CostPanel.tsx` | `globalCostLedger.ts` | TAK | `WORKING` |
| CENTRUM SYSTEMU | `showcase` | `ShowcaseWorkspace.tsx` | `omniClient.ts` | TAK | `WORKING` |
| CENTRUM SYSTEMU | `settings` | `Settings.tsx` + `AdaptiveUiPersonalization.tsx` | `store.ts`, `adaptiveLayout.ts`, `windowRegistry.ts` | TAK | `WORKING` |

## 4. Infrastruktura wspólna (Single Backend / Multi-Window)

- **Main Process IPC:** `electron/main.cjs`, `electron/window-registry.cjs`, `electron/preload.cjs` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `isTrustedIpc`).
- **Szyna synchronizacji:** `src/lib/windowSyncBus.ts` (`BroadcastChannel` + Electron IPC `jarvis:window-sync`, bez pętli echa).
- **Rejestr modułów i preferencji:** `src/lib/windowRegistry.ts` (`localStorage["jarvis.multiwindow.prefs.v1"]`, skala `100% / 110% / 125%`).
- **Rejestr statusu narzędzi:** `src/lib/toolStatusStore.ts` (`Ready / Running / Waiting / Completed / Failed / Cancelled / Unavailable`) podpięty do `src/lib/capabilityGateway.ts` i `src/lib/tools.ts`.
- **System wizualny (kaskada CSS w `src/main.tsx`):** `tokens.css` → `index.css` → `tacticalStudio.css` → `sovereignNexus.css` → `adaptiveCommandCenter.css` → `sovereignLuxuryWow.css` → `forgeMatrixFoundry.css` → `sovereignMatrixDesktop.css`.
