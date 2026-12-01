<!-- GENERATED: scripts/sync-project-state.mjs · sha256:372645b23ef5fe956262cb3630258337bf5486277cb811c94ab267f49282d959 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-01T20:06:21.923Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `5275997` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 40724bc | 0 | 2026-12-01T19:58:35.071Z | raport z commita 40724bc, HEAD to 5275997 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 40724bc | 0 | 2026-12-01T19:59:00.721Z | raport z commita 40724bc, HEAD to 5275997 — kod się różni |
| test | **STALE** | 40724bc | 0 | 2026-12-01T20:05:47.255Z | raport z commita 40724bc, HEAD to 5275997 — kod się różni · Test Files  397 passed (397) · Tests  3353 passed (3353) |
| build | **STALE** | 40724bc | 0 | 2026-12-01T19:59:47.141Z | raport z commita 40724bc, HEAD to 5275997 — kod się różni · built in 15.04s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 403 · `src/lib` 336 · `src/components` 87 · `android` 64 · `project-memory` 62 · `docs` 47 · `(root)` 24 · `scripts` 23 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `5275997` feat(colab,drive,ui): Central Google Drive AI Model Warehouse (SHA256, resume, HF cache recovery, L4/A100 prof
- `40724bc` chore(memory): record Colab Turbo (vLLM/GGUF) & Google Drive cache
- `ec7e50e` feat(colab,turbo): vLLM & GGUF llama.cpp Turbo engine with safe Transformers fallback + Google Drive LLM/Whisp
- `47152f9` chore(memory): record Colab routing audit, provenance transparency & integration tests
- `c0eab01` fix(routing,colab,ui): direct Colab tunnel bypass of proxyUrl 403, CU budget gate & visible model/provider/fal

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

## Dziennik agentów (42/42 poprawnych)
- 2026-12-01T20:06:21.650Z · antigravity · `central-drive-model-warehouse-l4-a100` → Zbudowac swieze paczki CI (ubuntu.yml i android-v2.yml) na v7-jarvis-live oraz udostepnic niezmienne
- 2026-12-01T19:44:23.369Z · antigravity · `colab-turbo-vllm-gguf-and-drive-cache` → Zbudowac swieze paczki CI (ubuntu.yml i android-v2.yml) na v7-jarvis-live i zaktualizowac karty pobi
- 2026-12-01T19:30:48.946Z · antigravity · `colab-routing-audit-and-provenance-transparency` → Opcjonalnie przebudowac APK i Ubuntu po potwierdzeniu przez uzytkownika.
- 2026-12-01T19:10:38.494Z · antigravity · `colab-vision-images-remote-shutdown-cu-saver` → Uruchomic swieze buildy CI ubuntu.yml i android-v2.yml na feat/jarvis-live-voice dla release v7-jarv
- 2026-12-01T18:38:18.073Z · antigravity · `live-model-status-auto-colab-balance-and-uncensored-powerhouses` → Zbudować i opublikować w GitHub Actions świeże artefakty v7-jarvis-live (Ubuntu .deb/.AppImage bez l
- **Następny krok (ostatnie zdarzenie):** Zbudowac swieze paczki CI (ubuntu.yml i android-v2.yml) na v7-jarvis-live oraz udostepnic niezmienne linki do obu notatnikow Colab.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
