<!-- GENERATED: scripts/sync-project-state.mjs · sha256:d96e472104d6cceb172d7f0de14a9589ed6237801cd566c11f9c44984bbfbd65 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-01T19:10:38.782Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `5bc8946` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (19 modułów, 154 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | b1592ad | 0 | 2026-12-01T19:01:56.227Z | raport z commita b1592ad, HEAD to 5bc8946 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | b1592ad | 0 | 2026-12-01T19:02:20.412Z | raport z commita b1592ad, HEAD to 5bc8946 — kod się różni |
| test | **STALE** | b1592ad | 0 | 2026-12-01T19:09:59.977Z | raport z commita b1592ad, HEAD to 5bc8946 — kod się różni · Test Files  394 passed (394) · Tests  3342 passed (3342) |
| build | **STALE** | b1592ad | 0 | 2026-12-01T19:03:05.522Z | raport z commita b1592ad, HEAD to 5bc8946 — kod się różni · built in 14.59s |
| apk | **STALE** | 2afee4f | — | 2026-11-24T16:46:50.811Z | sprawdzenie starsze niż 7 dni · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 400 · `src/lib` 335 · `src/components` 86 · `android` 64 · `project-memory` 59 · `docs` 47 · `(root)` 23 · `scripts` 22 · `electron` 19 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `5bc8946` feat(colab,vision,images,cu): uncensored Colab image gen, multimodal vision, remote shutdown, auto-idle & Smar
- `b1592ad` chore(memory): record live model status, auto-Colab, live CU balance & strong uncensored models
- `047868f` feat(colab,models,ux): real-time model status, zero-click auto-Colab, live CU balance & strong uncensored powe
- `b5f4d46` chore(memory): record Colab Neural PL Voice, Ubuntu-Android QR Bridge & license-free Ubuntu
- `f768afc` feat(voice,ubuntu,qr): Colab Neural PL TTS + Whisper ASR, Ubuntu-Android 1-scan QR bridge & license-free Ubunt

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

## Dziennik agentów (39/39 poprawnych)
- 2026-12-01T19:10:38.494Z · antigravity · `colab-vision-images-remote-shutdown-cu-saver` → Uruchomic swieze buildy CI ubuntu.yml i android-v2.yml na feat/jarvis-live-voice dla release v7-jarv
- 2026-12-01T18:38:18.073Z · antigravity · `live-model-status-auto-colab-balance-and-uncensored-powerhouses` → Zbudować i opublikować w GitHub Actions świeże artefakty v7-jarvis-live (Ubuntu .deb/.AppImage bez l
- 2026-12-01T18:10:21.047Z · antigravity · `colab-neural-voice-ubuntu-qr-and-license-free` → Zbudować i opublikować w GitHub Actions świeże artefakty v7-jarvis-live (Ubuntu .deb/.AppImage bez l
- 2026-12-01T17:12:37.057Z · antigravity · `zero-friction-autonomous-settings-and-rescue` → Zbudować odświeżone wydanie v7-jarvis-live (Android APK + Ubuntu .deb/.AppImage) i zaktualizować kar
- 2026-12-01T16:50:00.641Z · antigravity · `ubuntu-desktop-polish-and-live-colab-verify` → Zbudować i opublikować świeże JARVIS.deb + JARVIS.AppImage przez ubuntu.yml (v7-jarvis-live) oraz zw
- **Następny krok (ostatnie zdarzenie):** Uruchomic swieze buildy CI ubuntu.yml i android-v2.yml na feat/jarvis-live-voice dla release v7-jarvis-live oraz zaktualizowac karty pobierania.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
