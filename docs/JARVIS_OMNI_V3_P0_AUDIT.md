# JARVIS Omni-Owner v3.0 — Audyt P0 i baseline

| Pozycja | Wynik |
|---|---|
| Punkt startowy | `88725b6` na `feat/jarvis7-iteration2-workspace`, drzewo robocze czyste (`git status --short` puste) |
| Tag zapasowy | `backup/pre-omni-v3-20261217` → `88725b6` |
| Gałąź robocza | `feat/jarvis-omni-owner-v3` |
| Nośnik | `/dev/sda` USB 3.0 (RM=1), `/dev/sda3` ext4 `rw,noatime,nodiratime,commit=60`, UUID `ee5eb775-2e26-47ad-a3b3-7f60e714efc9`, 113 GB (22 GB zajęte, 90 GB wolne); `/tmp` = tmpfs 2 GB |
| Parametry jądra | `mitigations=off`, `usbcore.autosuspend=-1`, `nowatchdog` (bez zmian w GRUB) |
| SQLite | Electron 33.4.11 / Node 20.18.3: brak `node:sqlite`; systemowy Node 22.23.5: SQLite 3.54.1, WAL, FTS5 (`tokenchars '-_./+'`), `backup()` i `VACUUM INTO` — zweryfikowane na jednorazowej bazie w `/tmp` (usuniętej) |
| AI lokalne | Ollama działa na `127.0.0.1:11434`, **0 zainstalowanych modeli** |
| Sprzęt warsztatowy | brak `/dev/ttyUSB*` i `/dev/ttyACM*`, brak brokera MQTT |
| Chmura | plugin `gdrive` połączony z kontem właściciela |

## Baseline testów (`88725b6`)

Pełny `npx vitest run` wykonany na `88725b6` (to samo drzewo, bez zmian kodu): **463/467 plików, 4294/4298 testów PASS** (224,89 s). Cztery istniejące niepowodzenia (sprzed Iteracji 2):

1. `tests/colabModalParityAndPermissions.test.ts` — `selectToolsForColabGpu`
2. `tests/jarvisV633AsarPackaging.test.ts` — `app.asar vs extraResources laptop-bridge`
3. `tests/manual.test.ts` — `runIdFor`
4. `tests/trueDesktopAutonomyAudit.test.ts` — `electron/launch-app.cjs: kgx / qterminal`

`secret-scan`: czysto · `eslint`: 0 błędów · `tsc -b && vite build`: PASS · regresja wizualna `AFTER`: 0 overflow.

Kontrakty fal 1–2: `docs/JARVIS_OMNI_V3_CONTRACTS.md`. Lista ścieżek chronionych R4: `portable/protected-kernel-paths.json`.
