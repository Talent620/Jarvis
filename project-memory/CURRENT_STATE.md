<!-- GENERATED: scripts/sync-project-state.mjs · sha256:91b4ea5c529f5e59b133d297a4514099c71bb8f81ca631cd31062535c402992f · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-20T08:09:11.944Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `eca2e54` na `feat/jarvis-sovereign-nexus-v5` · zmiany w drzewie (poza project-memory): nie
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 247 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | 9ca0b43 | 0 | 2026-12-20T08:01:20.380Z | raport z commita 9ca0b43, HEAD to eca2e54 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | 9ca0b43 | 0 | 2026-12-20T08:02:10.502Z | raport z commita 9ca0b43, HEAD to eca2e54 — kod się różni · ✖ 2 problems (0 errors, 2 warnings) |
| test | **STALE** | 9ca0b43 | 0 | 2026-12-20T08:07:19.839Z | raport z commita 9ca0b43, HEAD to eca2e54 — kod się różni · Test Files  494 passed (494) · Tests  4489 passed (4489) |
| build | **STALE** | 9ca0b43 | 0 | 2026-12-20T08:08:45.468Z | raport z commita 9ca0b43, HEAD to eca2e54 — kod się różni · built in 25.45s |
| apk | **STALE** | eddd44b | — | 2026-12-11T01:15:59.721Z | sprawdzenie starsze niż 7 dni · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 500 · `src/lib` 441 · `docs` 258 · `project-memory` 155 · `src/components` 128 · `skills` 104 · `QA` 73 · `android` 65 · `scripts` 48 · `electron` 46 · `(root)` 31 · `portable` 30

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `eca2e54` feat(gemini-live-omni-wow): Gemini Live primary engine, Socratic deep memory, live PC app/data radar, persiste
- `9ca0b43` chore(memory): sync project state
- `2f91046` fix(startup): prevent env hydration race from falling back to quarantined xAI
- `78eeab4` chore(memory): sync project state
- `321f6e6` feat(ultimate-owner): default 100% autonomy, 0-cost SOTA router, Piper PL offline TTS, Google Drive memory syn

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

## Dziennik agentów (122/122 poprawnych)
- 2026-12-20T08:09:10.365Z · antigravity · `gemini-live-omni-wow-20261220` → Eksport 7 czystych plików do JARVIS_7_GEMINI_LIVE_OMNI_WOW_2026-12-20 i aktualizacja pamięci na Goog
- 2026-12-20T07:30:19.901Z · antigravity · `fix-startup-env-hydration-race-20261220` → Zrestartować JARVIS-a na DISPLAY=:0, potwierdzić brak kłódki na zrzucie okna i zaktualizować 7 plikó
- 2026-12-20T07:13:44.077Z · antigravity · `ultimate-owner-edition-20261220` → Eksport 7 czystych plików na Google Drive (JARVIS_7_ULTIMATE_VERIFIED_2026-12-20) i uruchomienie świ
- 2026-12-19T08:17:03.840Z · codex · `colab6h-omega-marathon` → Przejrzeć raport poranny i ewentualnie otwarte sprawy w worktree.
- 2026-12-17T21:33:37.623Z · antigravity · `jarvis7-ultimate-phase0-to-5` → Eksport 7 czystych plikow i upload na Google Drive do folderu JARVIS_7_ULTIMATE_VERIFIED_2026-12-17.
- **Następny krok (ostatnie zdarzenie):** Eksport 7 czystych plików do JARVIS_7_GEMINI_LIVE_OMNI_WOW_2026-12-20 i aktualizacja pamięci na Google Drive oraz restart na DISPLAY=:0.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
