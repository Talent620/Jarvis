<!-- GENERATED: scripts/sync-project-state.mjs · sha256:209159f521d518c3ed30a452c02b33b809e5fad986d7d0111be88680696701af · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-01T16:50:00.918Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `63a939f` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 084c987 | 0 | 2026-12-01T16:48:14.165Z | raport z commita 084c987, HEAD to 63a939f — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 084c987 | 0 | 2026-12-01T16:48:40.010Z | raport z commita 084c987, HEAD to 63a939f — kod się różni |
| test | **STALE** | 719aacf | 0 | 2026-12-01T12:13:06.058Z | raport z commita 719aacf, HEAD to 63a939f — kod się różni · Test Files  386 passed (386) · Tests  3278 passed (3278) |
| build | **STALE** | 084c987 | 0 | 2026-12-01T16:49:25.027Z | raport z commita 084c987, HEAD to 63a939f — kod się różni · built in 15.42s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 396 · `src/lib` 331 · `src/components` 85 · `android` 64 · `project-memory` 55 · `docs` 47 · `(root)` 23 · `scripts` 22 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `63a939f` fix(ubuntu): bundle live-voice + Node20 fallback, desktop jarvis-colab:// deep-links, Colab hot-swap proxy & U
- `084c987` docs(memory): record jarvis-model-hub-ux-and-qlora-trainer event
- `f65fb82` feat(ux): 1-tap model hub & live Colab GPU hot-swap (/api/catalog, /api/switch-model), simplified control cent
- `d54316f` docs(memory): record jarvis-colab-limits-autonomy-selfrepair event
- `244b94b` feat(autonomy): Colab CU stats & hard limits, 3-tier JARVIS self-repair, 1-click APK/Ubuntu profiles, Ubuntu D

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

## Dziennik agentów (35/35 poprawnych)
- 2026-12-01T16:50:00.641Z · antigravity · `ubuntu-desktop-polish-and-live-colab-verify` → Zbudować i opublikować świeże JARVIS.deb + JARVIS.AppImage przez ubuntu.yml (v7-jarvis-live) oraz zw
- 2026-12-01T16:24:21.157Z · antigravity · `jarvis-model-hub-ux-and-qlora-trainer` → Install updated v7-jarvis-live APK and open immutable SHA Phone Colab / Trainer Colab links to switc
- 2026-12-01T16:05:24.563Z · antigravity · `jarvis-colab-limits-autonomy-selfrepair` → Install updated v7-jarvis-live APK and open immutable SHA Colab link; on Ubuntu run npm run ubuntu:d
- 2026-12-01T15:47:12.830Z · antigravity · `jarvis-1click-colab-and-live-upgrade` → Install updated v7-jarvis-live APK and open immutable SHA Colab link to test 1-click pairing and Liv
- 2026-12-01T15:19:45.563Z · antigravity · `jarvis-autonomous-failover-and-colab-speed` → Zbudować podpisany APK v7-jarvis-live z poprawkami autonomicznego failoveru i szybkości Colab GPU.
- **Następny krok (ostatnie zdarzenie):** Zbudować i opublikować świeże JARVIS.deb + JARVIS.AppImage przez ubuntu.yml (v7-jarvis-live) oraz zweryfikować live na fizycznym Ubuntu.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
