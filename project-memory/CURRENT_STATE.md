<!-- GENERATED: scripts/sync-project-state.mjs · sha256:96b3c72d5e16100323013328fa548f7f6c3d8ede1ceccca43711734836d6de19 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-11-28T05:03:05.633Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `93903a6` na `feat/jarvis-forge-evolution` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (17 modułów, 139 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 93903a6 | 0 | 2026-11-28T04:55:54.894Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 93903a6 | 0 | 2026-11-28T04:56:17.814Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | 93903a6 | 0 | 2026-11-28T05:01:27.153Z | kod wyjścia 0 dla bieżącego stanu · Test Files  380 passed (380) · Tests  3204 passed (3204) |
| build | **PASS** | 93903a6 | 0 | 2026-11-28T05:02:13.123Z | kod wyjścia 0 dla bieżącego stanu · built in 14.35s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | APK zbudowany z 2afee4f, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 380 · `src/lib` 321 · `src/components` 84 · `android` 64 · `docs` 42 · `project-memory` 39 · `(root)` 20 · `electron` 18 · `scripts` 17 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `93903a6` test(audit,e2e,docs): fix Conversation hook invariant, add Master Engineer regression suite & structured audit
- `c70063b` perf(bundle): split 25.4% (-272.7 kB) from initial entry via lazy overlays, on-demand tool executors & dexie-v
- `3d820b5` fix(ui,a11y,compat): LIFO Escape stack, canonical PromptModal, focus traps, camera/mic lifecycle & Chrome 79 p
- `3cef184` fix(core,ai,vault,sync,voice,tools): harden consent escalation, 16-field secrets vault, IDB sync, SSE/abort & 
- `ffdf935` security(backend,electron,forge,siteos,proxy,android): comprehensive P0/P1 runtime, IPC, SSRF, OAuth & policy 

## Otwarte sprawy z istniejącej dokumentacji (25)
- K4. Dodać bootstrap Ubuntu — `docs/JARVIS_REPAIR_PLAN.md:43`
- K5. Zbudować i sprawdzić paczki Linux — `docs/JARVIS_REPAIR_PLAN.md:56`
- W2. Intuicyjny kreator integracji — `docs/JARVIS_REPAIR_PLAN.md:79`
- W4. MCP stdio na Ubuntu — fundament wykonany — `docs/JARVIS_REPAIR_PLAN.md:93`
- O1. Podział testów — `docs/JARVIS_REPAIR_PLAN.md:115`
- O3. Lekki profil lokalny — `docs/JARVIS_REPAIR_PLAN.md:131`
- R1. Trwały agent wykonawczy — `docs/JARVIS_REPAIR_PLAN.md:149`
- R2. Bezpieczne narzędzia generowane — `docs/JARVIS_REPAIR_PLAN.md:164`
- R3. Pamięć decyzji — `docs/JARVIS_REPAIR_PLAN.md:176`
- R4. Centrum autonomii — `docs/JARVIS_REPAIR_PLAN.md:185`
- R1: Zgłoszony przez użytkownika błąd 500 (Google/Gemini + druga funkcja równolegle) — `docs/horizon-memory.md:175`
- R2: Cel S9/Chrome 79 (es2019, bez `\p{L}`, bez lookbehind) i pułapka cudzysłowów — `docs/horizon-memory.md:177`
- R3: Brak fizycznego urządzenia elektroniki w sesji — protokół urządzeń wymaga — `docs/horizon-memory.md:179`
- BFF fail-closed `APP_TOKEN` na trasach relay — może zerwać wdrożenie bez `APP_TOKEN`. — `docs/DEVLOG.md:15`
- … +11 w CURRENT_STATE.json

## Dziennik agentów (20/20 poprawnych)
- 2026-11-28T05:03:05.381Z · antigravity · `universal-master-engineer-audit` → Wykonać odbiór fizyczny na docelowym Ubuntu wg docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electr
- 2026-11-28T02:29:40.548Z · antigravity · `jarvis-v6-1-guardian-soul-life-compass` → Wypchnąć feat/jarvis-forge-evolution i przebudować Ubuntu, Windows oraz Android w GitHub Actions.
- 2026-11-28T00:18:53.239Z · antigravity · `jarvis-v6-pioneer-updater-flow` → Wypchnąć gałąź feat/jarvis-forge-evolution (bez ruszania main), uruchomić workflow CI dla Ubuntu (.A
- 2026-11-27T16:28:44.690Z · antigravity · `jarvis-forge-phase5-closeout-acceptance` → Wykonać manualny odbiór fizycznego Ubuntu wg sekcji E.2 docs/JARVIS_FINAL_ACCEPTANCE.md (npm install
- 2026-11-27T15:49:11.760Z · antigravity · `jarvis-forge-phase5-real-autonomy` → Niezależny przegląd feat/jarvis-forge-evolution przez właściciela; opcjonalnie dodanie darmowego klu
- **Następny krok (ostatnie zdarzenie):** Wykonać odbiór fizyczny na docelowym Ubuntu wg docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electron safeStorage, desktopCapturer, Ctrl+Alt+X) oraz po akcepta

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
