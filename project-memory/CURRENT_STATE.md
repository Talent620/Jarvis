<!-- GENERATED: scripts/sync-project-state.mjs · sha256:e03ab894585edff5ed97cf9c0ad6643593175d7c061831144db62c38c77fadca · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-06T21:00:30.833Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `55be820` na `feat/antigravity-k53-laptop` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (25 modułów, 167 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **PASS** | 55be820 | 0 | 2026-12-06T20:53:07.203Z | kod wyjścia 0 dla bieżącego stanu · Skan sekretów: czysto. |
| lint | **PASS** | 55be820 | 0 | 2026-12-06T20:53:33.291Z | kod wyjścia 0 dla bieżącego stanu |
| test | **PASS** | 55be820 | 0 | 2026-12-06T20:59:28.601Z | kod wyjścia 0 dla bieżącego stanu · Test Files  417 passed (417) · Tests  3567 passed (3567) |
| build | **PASS** | 55be820 | 0 | 2026-12-06T21:00:19.246Z | kod wyjścia 0 dla bieżącego stanu · built in 16.43s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 422 · `src/lib` 351 · `project-memory` 106 · `src/components` 96 · `android` 65 · `docs` 47 · `scripts` 31 · `(root)` 28 · `electron` 27 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `55be820` Merge pull request #8 from Talent620/codex/jarvis-cloud-desktop
- `f76d0b3` chore(memory): verified snapshot and event for codex/jarvis-cloud-desktop merge readiness
- `0f6452a` fix(providers,ci,colab): complete Together AI wiring & proxy allowlist, install python3-pil in CI, point Colab
- `585e7b2` Sync: najnowsza wersja (bez sekretów)
- `99414ac` Save JARVIS Cloud Control and Colab progress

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

## Dziennik agentów (83/83 poprawnych)
- 2026-12-06T21:00:30.553Z · antigravity · `antigravity-k53-laptop` → Otworzyć PR feat/antigravity-k53-laptop -> main i zweryfikować CI (Tests + Build Ubuntu)
- 2026-12-06T19:04:03.333Z · antigravity · `merge-cloud-desktop-to-main` → Scalenie PR codex/jarvis-cloud-desktop -> main oraz publikacja paczek Ubuntu (.deb/.AppImage) i Andr
- 2026-12-05T05:24:10.818Z · codex · `cloud-control-resume-20261205` → Zalogować laptop i S22 do prywatnego Tailscale, potem sprawdzić Colab, GPU/CU i dostęp telefonu.
- 2026-12-05T02:19:34.561Z · codex · `cloud-desktop-systemd-start-stop` → Po autoryzacji zalogować Google Colab i tailnet S22; następnie zweryfikować rzeczywiste GPU/CU i poł
- 2026-12-05T02:15:29.919Z · codex · `cloud-desktop-autostart-and-recovery` → Po autoryzacji zalogować konto Google w Colab, uruchomić notebook i sparować worker; po konfiguracji
- **Następny krok (ostatnie zdarzenie):** Otworzyć PR feat/antigravity-k53-laptop -> main i zweryfikować CI (Tests + Build Ubuntu)

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
