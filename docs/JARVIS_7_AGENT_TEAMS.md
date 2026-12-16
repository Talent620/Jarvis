# JARVIS 7.0 — Agent Teams, DAG Orchestrator & Intelligent Router (P3)

## 1. Zespół 10 wyspecjalizowanych agentów (`src/lib/agentTeams.ts`)

| Rola (`AgentRoleId`) | Profil routera | Dozwolone narzędzia | Kontrakt wyjścia |
|---|---|---|---|
| `JARVIS_CORE` | `REASONING` | `agent_team_run`, `agent_team_status`, `task_status`, `open_screen` | Scalony raport końcowy + dowody |
| `RESEARCHER` | `RESEARCH` | `web_research`, `local_research_agent`, `browser_operator` | Zestawienie źródeł, parametry, braki |
| `DEVELOPER` | `CODING` | `autopilot_run`, `autopilot_status`, `system_files_read`, `system_files_write` | Lista plików, diff, kontrola składni |
| `SECURITY` | `REASONING` | `security_status`, `system_files_read` | Lista ryzyk i blokad RiskGuard |
| `DESIGNER` | `VISION` | `desktop_screen_inspect`, `open_screen` | Specyfikacja Workspace UI i kontrastu |
| `QA_TESTER` | `CODING` | `system_terminal`, `system_files_read`, `autopilot_status` | Raport testów PASS/FAIL z logiem |
| `BROWSER_OPERATOR` | `BROWSER` | `browser_operator`, `browser_tabs_list` | Zrzut, tabele, log prompt-injection |
| `BUSINESS_MANAGER` | `REASONING` | `impuls_status`, `impuls_bi_report`, `impuls_crm_manage` | Raport KPI + plan wymagający zgody |
| `ELECTRONICS_ENGINEER` | `ELECTRONICS` | `electronic_lab`, `iot_hub`, `printer_3d` | Obliczenia mocy, BOM, schemat + ostrzeżenia |
| `SYSTEM_ADMINISTRATOR` | `LOCAL` | `desktop_diagnose`, `hardware_health`, `system_workspace_status` | Stan CPU/RAM/PipeWire/USB |

## 2. Intelligent Model Router (`10 profili`) i `Cost Guard`

- Rozszerzono `ModelProfile` w `src/lib/modelHub.ts`: `FAST`, `REASONING`, `CODING`, `VISION`, `REALTIME_VOICE`, `RESEARCH`, `ELECTRONICS`, `BROWSER`, `LOCAL`, `HEAVY`.
- Funkcja `selectModelForProfile(profile, opts)` przestrzega `getCloudGpuWakePolicy()` — przy domyślnym trybie `manual` nigdy nie budzi uśpionego Colab/Modal.
- `src/lib/costGuard.ts` wymusza limity (`maxParallelAgents = 3` pod 8 GB RAM, `maxTotalTokens`, `maxEstimatedUsd`, `maxDurationMs`, `maxToolCalls`) i wylicza szacowany koszt przed startem (`FREE_LOCAL`, `KNOWN_PAID`, `UNKNOWN_PRICING`).

## 3. Koperty A2A i wykonanie DAG

- Niezależne węzły uruchamiane są równolegle w granicach `maxParallelAgents`; węzły zależne czekają na `deps` i otrzymują koperty `A2AMessageEnvelope` (`TASK_ASSIGN`, `EVIDENCE_REPORT`, `ERROR`).
- Każdy węzeł posiada timeout, retry z wykładniczym backoffem oraz wsparcie dla anulowania (`cancelAgentTeamRun`).
