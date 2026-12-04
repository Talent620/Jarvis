<!-- GENERATED: scripts/sync-project-state.mjs · sha256:66b596c3ce9b07f24b8eba9bf38e509b94aec0849c1d366123baf812fa64b0ce · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-04T13:16:36.613Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `ffdee53` na `feat/jarvis-live-voice` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (24 modułów, 163 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | ffdee53 | 0 | 2026-12-04T13:06:19.404Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | ffdee53 | 0 | 2026-12-04T13:07:05.725Z | kod wyjścia 0 dla bieżącego stanu · ✖ 1 problem (0 errors, 1 warning) |
| test | **PASS** | ffdee53 | 0 | 2026-12-04T13:13:42.946Z | kod wyjścia 0 dla bieżącego stanu · Test Files  413 passed (413) · Tests  3532 passed (3532) |
| build | **PASS** | ffdee53 | 0 | 2026-12-04T13:14:36.985Z | kod wyjścia 0 dla bieżącego stanu · built in 17.10s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 419 · `src/lib` 349 · `project-memory` 97 · `src/components` 95 · `android` 65 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `ffdee53` feat(live): Gemini Native Audio jako glowny silnik rozmowy + wznawianie sesji i hybrydowe domykanie tur
- `e76b745` fix(voice): przywroc dzwiek TTS na Androidzie i skroc latencje Qwen3/Colab w trybie glosowym
- `4279d0c` feat(live-voice): sharpen character, 130 mental models, sub-second clause TTS, WS tool curation & 6 voice refl
- `da0285f` feat(jarvis): full Android control, fast Gemini 2.5 Live Voice, xAI Grok & Google Drive KB
- `c1d25ac` chore(memory): record verified APK release build for bad83f9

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

## Dziennik agentów (74/74 poprawnych)
- 2026-12-04T13:16:36.283Z · antigravity · `gemini-live-api-and-hud-integration` → Zainstalowac nowy APK i sprawdzic plakietke Gemini Live oraz TTFA na telefonie.
- 2026-12-04T12:26:07.923Z · antigravity · `live-voice-gemini-native-primary` → Fizyczny test na Samsungu: TTFA Gemini Live, efekt audioStreamEnd, wznowienie przy zmianie Wi-Fi/LTE
- 2026-12-04T11:50:24.441Z · antigravity · `live-voice-tts-and-qwen3-latency-fix` → OPUS 5.5 Priorytet 1: spojny silnik rozmowy - pickInitialEngine wybiera loop gdy Colab/Modal aktywny
- 2026-12-04T10:56:30.838Z · antigravity · `live-voice-audit-character-autonomy` → Dispatch sequential android-v2.yml (full_control=true) for latest and v4-jarvis-apex-safe, verify re
- 2026-12-04T10:23:19.563Z · antigravity · `jarvis-android-voice-grok-drive` → Dispatch android-v2.yml (full_control=true) for latest & v4-jarvis-apex-safe, verify assets, user gr
- **Następny krok (ostatnie zdarzenie):** Zainstalowac nowy APK i sprawdzic plakietke Gemini Live oraz TTFA na telefonie.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
