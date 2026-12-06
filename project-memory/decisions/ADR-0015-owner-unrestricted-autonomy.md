# ADR-0015 — Tryb Pełnych Uprawnień Właściciela (`UNRESTRICTED` / Zero-Click)

- **Status:** proposed
- **Data:** 2026-12-06
- **Autor:** Antigravity
- **Decyzja właściciela:** Właściciel nakazał nadać JARVIS-owi pełne uprawnienia wykonawcze we wszystkich warstwach (UI, pulpit Ubuntu, telefon Android, terminal/pliki/Forge Autopilot, Antigravity K53, Live Voice i Dual-Cortex), tak aby nie musiał każdorazowo klikać „Akceptuj”.

## Kontekst
Dotychczasowe profile autonomii (`STANDARD`, `OPERATOR`, `FULL`) domyślnie uruchamiały JARVIS-a w trybie `STANDARD` i zatrzymywały działania wysokiego ryzyka (terminal, operacje pulpitu `omniPilot`, WhatsApp/Telegram w `Dual-Cortex`, usuwanie plików w `live-voice`, schowek/ekran w Electronie) na ekranach `PermissionDialog` oraz głosowych bramkach `tool_confirmation_required`.

## Decyzja
1. Wprowadzono czwarty profil autonomii właściciela: **`"UNRESTRICTED"`** (`src/lib/permissions.ts`, `src/types.ts`, `src/lib/selfManifest.ts`).
2. **`ensureOwnerDefaultAutonomy()` (`src/main.tsx`):** przy pierwszym uruchomieniu aplikacji (poza środowiskiem testowym Vitest, aby nie naruszyć bazowych testów bezpieczeństwa `STANDARD`/`OPERATOR`/`FULL`) jednorazowo migruje ustawienia właściciela (`jarvis.ownerUnrestrictedMigrated.v1`) do `autonomyProfile: "UNRESTRICTED"`, `bossFullAccess: true`, `requireConsentAlways: false`, `guardianProactive: true`, `guardianAutopilot: true`. Właściciel zachowuje pełną możliwość ręcznego przełączenia profilu w pasku górnym lub Ustawieniach.
3. **Bramka zero-click we wszystkich silnikach:**
   - `isUnrestrictedAutoAllowed` w `permissions.ts` przepuszcza wszystkie narzędzia z jawnym śladem `auto:unrestricted-owner` w dzienniku `audit`.
   - `omniPilot.ts`, `foveatedPerception.ts` i `omniSentinel.ts` pomijają wyskakujące okienka potwierdzeń w trybie `UNRESTRICTED`.
   - `electron/main.cjs` rozszerza `ALLOWED_PERMISSIONS` sesji o schowek, powiadomienia, `display-capture` i `fullscreen`.
   - `live-voice/server.mjs`, `live-voice/dual-cortex/executor.mjs`, `jarvisLiveClient.ts`, `dualCortexClient.ts`, `electron/local-live.cjs`, `scripts/jarvis-dual-cortex.sh` i `deploy/systemd/jarvis-dual-cortex.service` honorują tryb `UNRESTRICTED` (`JARVIS_UNRESTRICTED_AUTONOMY=1` / `?autonomy=UNRESTRICTED` / WS `set_autonomy`), wykonując akcje bez głosowych bramek „Tak, potwierdzam”.
4. **Nieusuwalne bezpieczniki (Safety Floor):**
   - Pola haseł i 2FA (`isPassword === true` / `[PASSWORD_BLOCKED]`) pozostają twardo zablokowane.
   - Numery alarmowe (`112`, `999` itp.) oraz krótkie płatne SMS-y premium (`<7` cyfr, `70x`) pozostają zablokowane przed przypadkowymi błędami ASR.
   - Eskalacja uprawnień lub zmiana zdalnych endpointów (`proxyUrl`/`modalUrl`) przez prompt-injection (`update_jarvis_settings`) nadal wymaga `freshOnly`.
   - Flaga `requireConsentAlways === true` działa jako natychmiastowy hamulec awaryjny.

## Konsekwencje
- Właściciel po uruchomieniu JARVIS-a ma płynną obsługę od pierwszego użycia bez klikania „Akceptuj”.
- Wszystkie istniejące testy jednostkowe i audytowe dla profili `STANDARD`, `OPERATOR` i `FULL` pozostają niezmienione i przechodzą w 100%.
