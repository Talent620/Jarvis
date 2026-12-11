<!-- GENERATED: scripts/sync-project-state.mjs · sha256:99938dbab49406247a08e40c20ad21d40658ce31e660143d58e0064fe509f0df · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-11T02:37:06.114Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `4fe47b0` na `fix/voice-truthful-ubuntu-browser-v634` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@6.3.3 · manifest JARVIS 6.3.3 (30 modułów, 205 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | eddd44b | 0 | 2026-12-11T01:16:01.024Z | raport z commita eddd44b, HEAD to 4fe47b0 — kod się różni · Skan sekretów: czysto. |
| lint | **STALE** | eddd44b | 0 | 2026-12-11T01:16:38.160Z | raport z commita eddd44b, HEAD to 4fe47b0 — kod się różni · ✖ 1 problem (0 errors, 1 warning) |
| test | **STALE** | eddd44b | 0 | 2026-12-11T01:26:00.543Z | raport z commita eddd44b, HEAD to 4fe47b0 — kod się różni · Test Files  444 passed (444) · Tests  3841 passed (3841) |
| build | **STALE** | eddd44b | 0 | 2026-12-11T01:17:46.510Z | raport z commita eddd44b, HEAD to 4fe47b0 — kod się różni · built in 22.27s |
| apk | **PASS** | eddd44b | — | 2026-12-11T01:15:59.721Z | zielony build + asset .apk dla eddd44b (różnice tylko w project-memory/) · v6.3.3-deb-startup-fix · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 450 · `src/lib` 383 · `project-memory` 142 · `src/components` 100 · `android` 65 · `docs` 52 · `scripts` 43 · `electron` 33 · `(root)` 29 · `ios` 15 · `live-voice` 14 · `forge` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `4fe47b0` chore(memory): sync project-memory after v6.3.3 deb startup fix release
- `eddd44b` Merge pull request #29 from Talent620/fix/deb-asar-laptop-bridge-v633
- `50b4888` fix(ci): use heredoc in ubuntu.yml app.asar verification
- `31d0fc8` fix(desktop-v6.3.3): resolve laptop-bridge modules from app.asar & fix .deb launch binary
- `299b468` chore(memory): sync project-memory after v6.3.2 total desktop control release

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

## Dziennik agentów (110/110 poprawnych)
- 2026-12-11T02:37:05.839Z · antigravity · `voice-truthful-ubuntu-browser-v634` → Test na zywym Ubuntu (NEEDS_LIVE_HARDWARE): glos 'zminimalizuj okno', 'czy Gemini generuje'; po akce
- 2026-12-11T01:01:08.463Z · antigravity · `jarvis-deb-asar-startup-fix-v633` → Wydac v6.3.3-deb-startup-fix i zweryfikowac start /opt/JARVIS/jarvis-ai-assistant na Ubuntu.
- 2026-12-10T19:00:01.598Z · antigravity · `jarvis-total-desktop-control-v632` → Weryfikacja na zywym GNOME Wayland/X11 i wielu monitorach (NEEDS_LIVE_HARDWARE), relog po aktualizac
- 2026-12-09T18:09:56.245Z · antigravity · `jarvis-full-unlock-showcase-v631` → Scalenie PR do main i odswiezenie wydan Ubuntu/Android v6.3.0-autonomous-operator + latest.
- 2026-12-09T15:46:25.926Z · antigravity · `jarvis-v63-release-update` → Scalenie PR #26 do main i publikacja instalatorow v6.3.0 (.deb, .AppImage, .apk, OTA) w GitHub Relea
- **Następny krok (ostatnie zdarzenie):** Test na zywym Ubuntu (NEEDS_LIVE_HARDWARE): glos 'zminimalizuj okno', 'czy Gemini generuje'; po akceptacji PR + wydanie

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed), ADR-0014-auto-updates-and-fault-immunity (proposed), ADR-0015-owner-unrestricted-autonomy (proposed), ADR-0016-voice-popup-auto-accept-and-live-priority (proposed), ADR-0017-colab-full-parity-and-unrestricted-tools (proposed), ADR-0018-jarvis-autonomy-and-command-center-3 (proposed), ADR-0019-jarvis-autonomous-intelligence-mesh-4 (proposed), ADR-0020-zero-touch-autonomous-ai-gateway (Accepted), ADR-0021-gemini-live-qwen38-dual-cortex (Accepted) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
