<!-- GENERATED: scripts/sync-project-state.mjs · sha256:f21e492d26c39045275b85a9a6a75936b1f4603f979a3be10aa259aeec9a9345 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-11-29T19:30:45.964Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `e67e604` na `feat/jarvis-forge-evolution` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 150 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | e67e604 | 0 | 2026-11-29T19:23:47.538Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | e67e604 | 0 | 2026-11-29T19:24:09.778Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | e67e604 | 0 | 2026-11-29T19:29:25.186Z | kod wyjścia 0 dla bieżącego stanu · Test Files  384 passed (384) · Tests  3265 passed (3265) |
| build | **PASS** | e67e604 | 0 | 2026-11-29T19:30:08.645Z | kod wyjścia 0 dla bieżącego stanu · built in 14.65s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | APK zbudowany z 2afee4f, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 384 · `src/lib` 325 · `src/components` 85 · `android` 64 · `docs` 43 · `project-memory` 41 · `(root)` 20 · `electron` 18 · `scripts` 17 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `e67e604` docs(audit,updater): add 15-section JARVIS_INDEPENDENT_AUDIT.md & type import.meta.env in updater
- `860e448` fix(updater): preserve RFC 6761 example.test fixture compatibility in test mode only
- `781b49b` fix(brain,ollama,forge,error-doctor): fix 4k local ctx tool overflow, CPU prefill budget, string verifyCommand
- `f08020d` fix(cognition,polymath,plugins): fix Polish l normalization, math defaults, validators, JSON string repair & R
- `eba2e77` fix(core,resilience,vault,voice): harden consent gates, overflow alternation, Error Doctor & secret redaction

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

## Dziennik agentów (22/22 poprawnych)
- 2026-11-29T19:30:45.692Z · antigravity · `jarvis-independent-deep-audit` → Wykonać odbiór na fizycznym Ubuntu według docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electron, I
- 2026-11-29T01:14:18.485Z · antigravity · `jarvis-hyper-wisdom-error-doctor` → Odbiór fizycznego Ubuntu wg JARVIS_PHYSICAL_HANDOFF_GUIDE.md lub zlecenie lokalnego scalenia do main
- 2026-11-28T05:03:05.381Z · antigravity · `universal-master-engineer-audit` → Wykonać odbiór fizyczny na docelowym Ubuntu wg docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electr
- 2026-11-28T02:29:40.548Z · antigravity · `jarvis-v6-1-guardian-soul-life-compass` → Wypchnąć feat/jarvis-forge-evolution i przebudować Ubuntu, Windows oraz Android w GitHub Actions.
- 2026-11-28T00:18:53.239Z · antigravity · `jarvis-v6-pioneer-updater-flow` → Wypchnąć gałąź feat/jarvis-forge-evolution (bez ruszania main), uruchomić workflow CI dla Ubuntu (.A
- **Następny krok (ostatnie zdarzenie):** Wykonać odbiór na fizycznym Ubuntu według docs/JARVIS_PHYSICAL_HANDOFF_GUIDE.md (natywny Electron, IPC jarvis:forge-ensure-local, safeStorage, GPU/VRAM, audio/k

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
