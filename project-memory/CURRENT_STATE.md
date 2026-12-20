<!-- GENERATED: scripts/sync-project-state.mjs · sha256:a3c25e3397cc136d4436ee47e9900b042f5be69b6da2b3a30fff4a9835de8ae8 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-20T09:54:31.347Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `9c11d21` na `feat/jarvis-sovereign-nexus-v5` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 255 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 8f0f366 | 0 | 2026-12-20T09:44:50.574Z | raport z commita 8f0f366, HEAD to 9c11d21 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 8f0f366 | 0 | 2026-12-20T09:45:47.837Z | raport z commita 8f0f366, HEAD to 9c11d21 — kod się różni · ✖ 2 problems (0 errors, 2 warnings) |
| test | **STALE** | 8f0f366 | 0 | 2026-12-20T09:51:54.002Z | raport z commita 8f0f366, HEAD to 9c11d21 — kod się różni · Test Files  497 passed (497) · Tests  4561 passed (4561) |
| build | **STALE** | 8f0f366 | 0 | 2026-12-20T09:53:32.928Z | raport z commita 8f0f366, HEAD to 9c11d21 — kod się różni · built in 29.91s |
| apk | **STALE** | eddd44b | — | 2026-12-11T01:15:59.721Z | sprawdzenie starsze niż 7 dni · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 503 · `src/lib` 450 · `docs` 258 · `project-memory` 157 · `src/components` 129 · `skills` 104 · `QA` 73 · `android` 65 · `scripts` 48 · `electron` 46 · `(root)` 31 · `portable` 30

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `9c11d21` feat(jarvis7): next-level polish, X11 focus aliases, live AI boardroom prefetch, soundscape, QR wand, inline m
- `8f0f366` chore(memory): sync project state
- `6e5167c` fix(boot): emit unified all-connected status immediately before background integration probes
- `44237f2` chore(memory): sync project state
- `80b9d42` feat(boardroom-autoconnect-ui): Unified Boot Auto-Connect, Dual-Voice Boardroom (Marek vs Zofia), Voiceprint L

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

## Dziennik agentów (125/125 poprawnych)
- 2026-12-20T09:54:30.826Z · antigravity · `jarvis7-nextlevel-polish` → Uruchomić świeżego JARVIS-a na DISPLAY=:0 i wykonać zrzut ekranu weryfikacyjny AFTER.
- 2026-12-20T09:20:51.208Z · antigravity · `jarvis7-boardroom-autoconnect-ui` → Pełny backup paczki kodu na Google Drive (JARVIS_7_BOARDROOM_AUTOCONNECT_2026-12-20)
- 2026-12-20T09:00:32.345Z · antigravity · `jarvis7-reality-fork-char-freeapi` → Opcjonalnie dodać darmowy klucz Gemini AI Studio w Ustawieniach dla Gemini Live audio<->audio
- 2026-12-20T08:09:10.365Z · antigravity · `gemini-live-omni-wow-20261220` → Eksport 7 czystych plików do JARVIS_7_GEMINI_LIVE_OMNI_WOW_2026-12-20 i aktualizacja pamięci na Goog
- 2026-12-20T07:30:19.901Z · antigravity · `fix-startup-env-hydration-race-20261220` → Zrestartować JARVIS-a na DISPLAY=:0, potwierdzić brak kłódki na zrzucie okna i zaktualizować 7 plikó
- **Następny krok (ostatnie zdarzenie):** Uruchomić świeżego JARVIS-a na DISPLAY=:0 i wykonać zrzut ekranu weryfikacyjny AFTER.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
