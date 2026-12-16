# JARVIS 7.0 — Command Center, Puls Dnia i Task Center (P2)

## 1. Architektura Centrum Dowodzenia

Moduły operacyjne działają w wspólnym szkielecie `Global Workspace Shell` (`body.ows-shell`) bez nakładających się małych kart:

1. **Overview / Puls Dnia (`GrowthDayPanel.tsx`, `moduleId="growthDay"`):**
   - Pobiera wyłącznie rzeczywiste wskaźniki ze `store.data` (`tasks`, `leads`, `financeProjects`) oraz aktualny stan sesji (`getConversationSession()`), kolejki P4 (`listAutonomousTasks()`), polityki GPU (`getCloudGpuWakePolicy()`, jawna plakietka `GPU MANUAL`), połączenia Colab (`getColabStatus()`) oraz audytu `CapabilityGateway` (`getGatewayAudit()`).
2. **Task Center (`GoalStatusPanel.tsx`, `moduleId="goalStatus"`):**
   - Integruje trwałe cele IndexedDB (`goalState` / `goalRuntime`), kolejkę misji w tle (`missionQueue`), monitory Desktop (`desktop().monitorCommand`) oraz zadania P4 (`AutonomousTasksSection`).
   - Zawiera wizualny graf zależności **DAG** (`src/components/workspace/TaskDagGraph.tsx`) z topologicznym rozkładem warstw, ochroną przed cyklami i podglądem dowodu wykonania (`evidence`) w głównym oknie roboczym.
3. **Jarvis Forge IDE (`ForgeWorkspace.tsx`, `moduleId="forge"`):**
   - Eksplorator zmodyfikowanych plików + historia przebiegów w lewym panelu, edytor Diff / Planu / Pamięci w centrum (z zachowanymi kartami `autopilot-decision-card` i `autopilot-verdict-card`), inspektor sprzętu/dostawców/ADR po prawej i logi testów w dolnym panelu.
4. **Zadania GTD & Projekty (`TaskHub.tsx`, `Projects.tsx`):**
   - Trzypanelowy podział filtrów GTD, listy zadań z parserem NLP i inspektora zadania/dokumentów z pełną semantyką klawiatury (`<button type="button">`).
5. **Kreator Stron & Sklepów IDE (`WebStudio.tsx`, `src/lib/webStudioIde.ts`):**
   - 8 etapów (`WEB_STUDIO_8_STEPS`), parser sekcji `parse5`, manipulacja DOM (`moveHtmlSection`, `removeHtmlSection`, `insertHtmlSectionPreset`), Inspektor stylów/SEO, stos `Undo/Redo`, presety `Desktop/Tablet/Mobile` + zoom `75/100/125%`, oraz bramka publikacji `evaluateWebPublishReadiness` powiązana z `capabilityGateway` (`web.publishSiteOs`, poziom `EXTERNAL`, `requiresApproval: true`).
