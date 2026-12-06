<!-- GENERATED: scripts/sync-project-state.mjs · sha256:80ae41189714975713ed934ad321c91f602ee5a342ebc4db94fa40d6a6a29f62 · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-06T21:41:20.496Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `4efd972` na `feat/dual-cortex-voice-os` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (26 modułów, 170 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 4efd972 | 0 | 2026-12-06T21:33:44.770Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 4efd972 | 0 | 2026-12-06T21:34:13.168Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | 4efd972 | 0 | 2026-12-06T21:40:14.200Z | kod wyjścia 0 dla bieżącego stanu · Test Files  418 passed (418) · Tests  3582 passed (3582) |
| build | **PASS** | 4efd972 | 0 | 2026-12-06T21:41:04.714Z | kod wyjścia 0 dla bieżącego stanu · built in 16.32s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 423 · `src/lib` 352 · `project-memory` 107 · `src/components` 97 · `android` 65 · `docs` 47 · `scripts` 33 · `(root)` 28 · `electron` 28 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `4efd972` feat(desktop): run Antigravity inside JARVIS with ASUS K53TK QEMU compat + laptop MCP control
- `55be820` Merge pull request #8 from Talent620/codex/jarvis-cloud-desktop
- `f76d0b3` chore(memory): verified snapshot and event for codex/jarvis-cloud-desktop merge readiness
- `0f6452a` fix(providers,ci,colab): complete Together AI wiring & proxy allowlist, install python3-pil in CI, point Colab
- `585e7b2` Sync: najnowsza wersja (bez sekretów)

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

## Dziennik agentów (84/84 poprawnych)
- 2026-12-06T21:41:20.239Z · antigravity · `dual-cortex-ubuntu-android` → Przetestować fizyczne parowanie telefonu po LAN/Tailscale i opcjonalnie skonfigurować uinput (--setu
- 2026-12-06T21:00:30.553Z · antigravity · `antigravity-k53-laptop` → Otworzyć PR feat/antigravity-k53-laptop -> main i zweryfikować CI (Tests + Build Ubuntu)
- 2026-12-06T19:04:03.333Z · antigravity · `merge-cloud-desktop-to-main` → Scalenie PR codex/jarvis-cloud-desktop -> main oraz publikacja paczek Ubuntu (.deb/.AppImage) i Andr
- 2026-12-05T05:24:10.818Z · codex · `cloud-control-resume-20261205` → Zalogować laptop i S22 do prywatnego Tailscale, potem sprawdzić Colab, GPU/CU i dostęp telefonu.
- 2026-12-05T02:19:34.561Z · codex · `cloud-desktop-systemd-start-stop` → Po autoryzacji zalogować Google Colab i tailnet S22; następnie zweryfikować rzeczywiste GPU/CU i poł
- **Następny krok (ostatnie zdarzenie):** Przetestować fizyczne parowanie telefonu po LAN/Tailscale i opcjonalnie skonfigurować uinput (--setup-uinput) na docelowym laptopie z sesją Wayland

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed), ADR-0013-dual-cortex-ubuntu-android (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
