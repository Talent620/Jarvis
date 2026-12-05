<!-- GENERATED: scripts/sync-project-state.mjs · sha256:ba1331e671c61585788b5d84c049821342e222f7ee0e1d7aa546eec4b5b79fda · DO NOT EDIT -->
# JARVIS — CURRENT STATE (generowany)

> Wygenerowano 2026-12-05T05:50:28.045Z przez `scripts/sync-project-state.mjs`. **Nie edytuj ręcznie** — `npm run memory:sync`.
> Statusy: PASS tylko z rzeczywistego uruchomienia dla bieżącego commita i drzewa; brak danych = UNKNOWN.

## Repozytorium
- Commit `bfd7ef6` na `codex/jarvis-cloud-desktop` · zmiany w drzewie (poza project-memory): TAK
- Zdalne: origin → github.com (https) · upstream: NONE
- Projekt: jarvis-ai-assistant@2.0.0 · manifest JARVIS 5.0.0-production-rc (24 modułów, 164 narzędzi)

## Weryfikacja (rzeczywiste uruchomienia)
| Check | Status | Commit | Kod | Kiedy | Szczegóły |
|---|---|---|---|---|---|
| secret-scan | **STALE** | bfd7ef6 | 0 | 2026-12-05T02:28:46.847Z | kod zmienił się po uruchomieniu (inny odcisk drzewa) · Skan sekretów: czysto. |
| lint | **STALE** | bfd7ef6 | 0 | 2026-12-05T02:31:02.012Z | kod zmienił się po uruchomieniu (inny odcisk drzewa) · ✖ 1 problem (0 errors, 1 warning) |
| test | **STALE** | bfd7ef6 | 1 | 2026-12-05T01:24:57.444Z | kod zmienił się po uruchomieniu (inny odcisk drzewa) · Test Files  11 failed \| 404 passed (415) · Tests  14 failed \| 3528 passed (3542) |
| build | **STALE** | bfd7ef6 | 0 | 2026-12-05T02:34:47.576Z | kod zmienił się po uruchomieniu (inny odcisk drzewa) · built in 1m 20s |
| apk | **STALE** | bad83f9 | — | 2026-12-04T09:39:35.563Z | APK zbudowany z bad83f9, nie z HEAD · v4-jarvis-apex-safe · jarvis-apex-v4.apk |

## Główne moduły (pliki śledzone)
`tests` 419 · `src/lib` 349 · `project-memory` 101 · `src/components` 95 · `android` 65 · `docs` 47 · `electron` 27 · `(root)` 24 · `scripts` 23 · `ios` 15 · `forge` 13 · `proxy` 13

## Workflowy CI
`android-v2.yml` (workflow_dispatch/push) · `android.yml` (push/workflow_dispatch) · `deploy-modal.yml` (workflow_dispatch) · `ios.yml` (workflow_dispatch/push) · `ollama-exe.yml` (workflow_dispatch/push) · `release.yml` (workflow_dispatch/push) · `sd-exe.yml` (workflow_dispatch/push) · `test.yml` (push/pull_request/workflow_dispatch) · `ubuntu.yml` (workflow_dispatch/pull_request/push) · `windows.yml` (workflow_dispatch/push)

## Ostatnie commity
- `bfd7ef6` feat(live): glosowe narzedzie sync_google_keys do odswiezania kluczy z konta Google
- `464d069` fix(live): usun additionalProperties ze schematow narzedzi Gemini Live (WS 1007)
- `d5e12f7` fix(live): resync kluczy Gemini z konta Google przy odrzuconym kluczu
- `43e088a` feat(live): Gemini Live z auto-sync 8 kluczy Google, rotacja limitow i HUD TTFA
- `ffdee53` feat(live): Gemini Native Audio jako glowny silnik rozmowy + wznawianie sesji i hybrydowe domykanie tur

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

## Dziennik agentów (81/81 poprawnych)
- 2026-12-05T05:24:10.818Z · codex · `cloud-control-resume-20261205` → Zalogować laptop i S22 do prywatnego Tailscale, potem sprawdzić Colab, GPU/CU i dostęp telefonu.
- 2026-12-05T02:19:34.561Z · codex · `cloud-desktop-systemd-start-stop` → Po autoryzacji zalogować Google Colab i tailnet S22; następnie zweryfikować rzeczywiste GPU/CU i poł
- 2026-12-05T02:15:29.919Z · codex · `cloud-desktop-autostart-and-recovery` → Po autoryzacji zalogować konto Google w Colab, uruchomić notebook i sparować worker; po konfiguracji
- 2026-12-05T01:36:20.065Z · codex · `jarvis-cloud-desktop-continuation` → Po uzyskaniu logowania Google uruchomić notebook i sparować worker; po skonfigurowaniu tailnetu uruc
- 2026-12-04T14:14:14.540Z · antigravity · `voice-sync-google-keys-tool` → Zainstalowac APK; powiedziec JARVIS-owi 'odswiez klucze'.
- **Następny krok (ostatnie zdarzenie):** Zalogować laptop i S22 do prywatnego Tailscale, potem sprawdzić Colab, GPU/CU i dostęp telefonu.

## Decyzje: ADR-0001-project-memory (proposed (czeka na recenzję człowieka lub innego agenta)), ADR-0002-autocore (accepted), ADR-0003-apex-linux-android-ux (proposed), ADR-0004-omni-pilot (proposed), ADR-0005-omni-frontier (proposed), ADR-0006-ux-obsidian-precision (proposed), ADR-0007-symbiont-ghost-ar (proposed), ADR-0008-master-interface-and-siteos2 (proposed), ADR-0009-jarvis-forge-evolution (proposed), ADR-0010-jarvis-live-voice (proposed), ADR-0011-full-autonomy-direct-phone-actions (proposed), ADR-0012-staged-readiness-gate-and-zero-key-ai (proposed) · nieudane podejścia: 9

## Ostrzeżenia
- brakujące dokumenty referencyjne: docs/JARVIS_CONTROL_CENTER.md, JARVIS_BACKLOG.md, JARVIS_NEXT.md
