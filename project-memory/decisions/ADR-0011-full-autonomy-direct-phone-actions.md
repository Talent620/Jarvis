# ADR-0011: Pełna autonomia osobista A→Z (`FULL`) i bezpośrednie akcje telefonu na Androidzie

- **Status:** proposed
- **Data:** 2026-12-02
- **Autor:** antigravity
- **Zakres:** `src/types.ts`, `src/lib/permissions.ts`, `src/lib/selfManifest.ts`, `src/lib/systemActions.ts`, `src/lib/deviceControl.ts`, `src/lib/localToolCommands.ts`, `src/components/PermissionDialog.tsx`, `src/components/LiveOverlay.tsx`, `src/components/Settings.tsx`, `src/App.tsx`, `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/java/net/serwer256/jarvis/SystemActionsPlugin.java`

## Kontekst
Właściciel zażądał bezpośrednio, aby codzienne akcje telefonu (np. wysłanie SMS, połączenie, nawigacja, otwieranie aplikacji) były wykonywane **od A do Z** bez powtarzającego się okna `🔐 Zgoda na akcję` ani ręcznego klikania przycisku „Wyślij” / zielonej słuchawki w systemowych aplikacjach po zatwierdzeniu.

Jednocześnie muszą pozostać nienaruszone:
1. Domyślne gwarancje bezpieczeństwa dla profili `STANDARD` i `OPERATOR` oraz wszystkie istniejące testy bezpieczeństwa (`tests/permissions.test.ts`, `tests/operatorAutonomy.test.ts`, `tests/productionStage1Security.test.ts`).
2. Zgodność z Google Play Protect (Rozszerzona ochrona przed oszustwami blokuje sideload APK wyłącznie dla 4 uprawnień: `RECEIVE_SMS`, `READ_SMS`, `BIND_NOTIFICATION_LISTENER_SERVICE`, `BIND_ACCESSIBILITY_SERVICE` — bez `SEND_SMS` i `CALL_PHONE`).
3. Ochrona przed nadużyciami: hasła (`isPassword`), płatności/bankowość, usuwanie danych, narzędzia systemowe (`system_terminal`, `desktop_power`, `autopilot_*`), masowe wysyłki, krótkie płatne numery SMS (`<7` cyfr) oraz numery alarmowe (`112`/`997`/`998`/`999`).

## Decyzja
1. **Nowy, jawnie włączany profil `autonomyProfile: "FULL"` (`⚡ A→Z`):**
   - Profile `STANDARD` (domyślny) i `OPERATOR` działają bez zmian.
   - W trybie `FULL` osobiste narzędzia A→Z (`send_sms`, `text_contact`, `make_call`, `call_contact`, `navigate_to`, `open_service`, `open_url`, `smart_home`, `run_scene`, `gmail_send`, `gmail_reply`, `gcal_add`, bezpieczne akcje otwierania/nawigacji) wykonują się natychmiast bez popupu zgody (zarówno na czacie, jak i w `LiveOverlay`), z pełnym zapisem audytu.
   - Twarde granice pozostają aktywne zawsze: `isPassword` (bezwzględna blokada), `requireConsentAlways` (nadrzędny przełącznik), kategorie RiskGuard `money`/`security`/`delete`, narzędzia systemowe/destrukcyjne, krótkie numery SMS `<7` cyfr, numery alarmowe oraz próba eskalacji do `FULL` przez narzędzie LLM `update_jarvis_settings`.
2. **Natywne wykonanie A→Z w Androidzie (`SystemActionsPlugin.java` + `AndroidManifest.xml`):**
   - Dodano wyłącznie `SEND_SMS` i `CALL_PHONE` (celowo BEZ `READ_SMS` i `RECEIVE_SMS`) oraz rozszerzone `<queries>` Android 11+ (`tel`, `smsto`, `sms`, `mailto`, `MAIN/LAUNCHER`).
   - `sendSmsDirect` wysyła wieloczęściowe SMS-y (z polskimi znakami) bezpośrednio przez `SmsManager.sendMultipartTextMessage` z weryfikacją statusu nadania, a w razie braku uprawnień (w tym Android 15/16 Restricted Settings) łagodnie otwiera gotowy SMS i udostępnia skrót 1-klik `openAppPermissions`.
   - `makeCallDirect` uruchamia bezpośrednie połączenie przez `Intent.ACTION_CALL` (z ochroną numerów alarmowych przez `ACTION_DIAL`).
3. **UX 1-klik dla początkujących:**
   - `PermissionDialog` zastępuje surowy JSON czytelnym podsumowaniem po polsku i udostępnia przycisk **`⚡ Zezwól i rób takie rzeczy sam (od A do Z)`**.
   - Przełącznik `⚡ Rób sam od A do Z` dostępny w 1 klik w górnym popoverze modelu oraz w Ustawieniach (karta `4. Autonomia i gotowość`) wraz z żywym statusem uprawnień Androida i skrótem do odblokowania SMS na Androidzie 15/16.
   - `parseLocalToolCommand` obsługuje jawne komendy `wyślij sms na <numer> …` oraz `zadzwoń na <numer>` w 0 ms (nadal przez `runTool`, zgodę i audyt).

## Konsekwencje
- Pełne wykonanie bezpośrednie SMS/telefon wymaga zainstalowania zaktualizowanego pliku `jarvis-apex-v4.apk` (ten sam podpis keystore → aktualizacja w miejscu bez utraty danych); samo OTA aktualizuje natychmiast logikę autonomii A→Z, UI i fallback.
- Na Androidzie 15/16 dla sideloaded APK system wymaga jednorazowego odblokowania „Zezwól na ustawienia z ograniczeniami” przed przyznaniem `SEND_SMS` — aplikacja prowadzi użytkownika przyciskiem 1-klik prosto na ekran Informacji o aplikacji.
