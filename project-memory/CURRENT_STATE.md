<!-- GENERATED: scripts/sync-project-state.mjs · sha256:cc6bdc9bb8114c073ee9b5cc4aab3666f8cd81830d3318ca1b82259c20313660 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-02T12:49:28.851Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `344c3bf` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (21 modułów, 155 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 344c3bf | 0 | 2026-12-02T12:44:16.685Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 344c3bf | 0 | 2026-12-02T12:44:45.357Z | kod wyjścia 0 dla bieżącego stanu |
| test | **STALE** | ca352c7 | 0 | 2026-12-02T12:21:03.748Z | raport z commita ca352c7, HEAD to 344c3bf — kod się różni · Test Files  407 passed (407) · Tests  3445 passed (3445) |
| build | **PASS** | 344c3bf | 0 | 2026-12-02T12:45:37.806Z | kod wyjścia 0 dla bieżącego stanu · built in 18.08s |
| apk | **PASS** | 344c3bf | — | 2026-12-02T12:49:28.254Z | zielony build + asset .apk dla HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 413 · `src/lib` 346 · `src/components` 94 · `project-memory` 75 · `android` 64 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `344c3bf` fix(colab): fallback L4 -> T4 on 'Precondition check failed.', cache-bust notebook raw URL & cleanup orphaned 
- `de265e6` chore(memory): record Colab Tesla T4 HTTP 500 fix
- `1e3e00a` fix(colab): prevent Tesla T4 Gemma3 FP16 NaN HTTP 500 & harden /v1/chat/completions
- `6d9f64f` chore(memory): record Colab 1-tap token.json picker, full checks PASS & OTA release
- `ca352c7` feat(colab): add 1-tap token.json file picker & mobile paste JSON healing

## Otwarte sprawy z istniejącej dokumentacji (21)
- K4. Dodać bootstrap Ubuntu — `docs/JARVIS_REPAIR_PLAN.md:43`
- K5. Zbudować i sprawdzić paczki Linux — `docs/JARVIS_REPAIR_PLAN.md:56`
- W4. MCP stdio na Ubuntu — fundament wykonany — `docs/JARVIS_REPAIR_PLAN.md:95`
- R1. Trwały agent wykonawczy — `docs/JARVIS_REPAIR_PLAN.md:155`
- R2. Bezpieczne narzędzia generowane — `docs/JARVIS_REPAIR_PLAN.md:170`
- R3. Pamięć decyzji — `docs/JARVIS_REPAIR_PLAN.md:182`
- R1: Zgłoszony przez użytkownika błąd 500 (Google/Gemini + druga funkcja równolegle) — `docs/horizon-memory.md:175`
- R2: Cel S9/Chrome 79 (es2019, bez `\p{L}`, bez lookbehind) i pułapka cudzysłowów — `docs/horizon-memory.md:177`
- R3: Brak fizycznego urządzenia elektroniki w sesji — protokół urządzeń wymaga — `docs/horizon-memory.md:179`
- BFF fail-closed `APP_TOKEN` na trasach relay — może zerwać wdrożenie bez `APP_TOKEN`. — `docs/DEVLOG.md:15`
- `admin.ts` — sekret szyfrowany numerem telefonu (hash w bundlu) → zmiana logowania właściciela + migracja. — `docs/DEVLOG.md:16`
- consent fail-closed dla outbound — zmienia tryb live (hands-free). — `docs/DEVLOG.md:17`
- `brain.ts` globalny stan modułu → parametry — poprawne, ale zmienia treść promptu w trybie live. — `docs/DEVLOG.md:18`
- Keystore w repo + rotacja klucza; self-signed EXE — nieodwracalne wobec Sklepu Play. — `docs/DEVLOG.md:19`
- … +7 w CURRENT_STATE.json

## Dziennik agentów (54/54 poprawnych)
- 2026-12-02T12:49:28.542Z · antigravity · `colab-precondition-fallback` → User updates OTA and connects Colab GPU (AUTO/T4) seamlessly
- 2026-12-02T12:37:25.617Z · antigravity · `colab-t4-gemma3-500-fix` → User restarts Colab GPU in JARVIS Apex (Stop -> Start) to pick up fixed notebook from GitHub raw
- 2026-12-02T12:22:17.499Z · antigravity · `colab-token-file-picker` → Verify user connects Colab GPU on Samsung Android via OTA update and 1-tap token.json picker
- 2026-12-02T08:39:03.244Z · antigravity · `horizon-os-v2-full-polish-and-release` → Przetestowac instalacje/aktualizacje OTA 1-klikiem na fizycznym telefonie Android oraz paczki Ubuntu
- 2026-12-02T06:06:35.082Z · antigravity · `horizon-os-ui` → Optionally trigger Android APK & Ubuntu Desktop CI builds on feat/jarvis-live-voice to publish Relea
- **Następny krok (ostatnie zdarzenie):** User updates OTA and connects Colab GPU (AUTO/T4) seamlessly

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
