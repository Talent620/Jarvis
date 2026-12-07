# ADR-0016 — Głosowy Auto-Klikacz Okienek („Potwierdzam → Akceptuj”) i Priorytet Rozmowy na Żywo

- **Status:** proposed
- **Data:** 2026-12-06
- **Autor:** Antigravity
- **Decyzja właściciela:** Właściciel poprosił o zawsze dostępną, pełną głosową rozmowę na żywo z jeszcze większą autonomią, tak aby w sytuacji pojawienia się wyskakującego okna (wewnętrznego lub systemowego) powiedzenie *„potwierdzam”* / *„akceptuj”* powodowało natychmiastowe kliknięcie przycisku pozytywnego (**Akceptuj / Zezwól / Potwierdź / Tak / OK**).

## Kontekst
1. Silnik `Gemini Live Native Audio` (`LiveOverlay.tsx`) działa w prawdziwym trybie WebSocket Audio↔Audio (~300–600 ms z wbudowanym VAD i barge-in), przewyższając tunel Colab (który wymaga wielu sekwencyjnych etapów HTTP i zimnego startu).
2. Dotychczas `PermissionDialog` tworzył własny `SpeechRecognition` kolidujący z mikrofonem `LiveOverlay`, nie obsługiwał słów `akcept` / `akceptuj` / `akceptuję` / `zatwierdź`, a `LiveOverlay` oraz `Dual-Cortex` nie miały jednolitego klikacza zewnętrznych wyskakujących okien systemowych Ubuntu/Windows/Android.

## Decyzja
1. **Rozszerzenie słownika zgody (`src/lib/voiceConsent.ts`, `live-voice/server.mjs`):** dodano formy `akcept`, `akceptuj`, `akceptuję`, `zaakceptuj`, `zatwierdź`, `zatwierdzam`, `potwierdź` obok `potwierdzam`/`tak`/`zgoda` (z zachowaniem odrzucania luźnych słów-akcji takich jak *„wyślij”* czy *„rób”*).
2. **Bezkonfliktowy most dla `PermissionDialog`, `OmniPilot` i `Sentinel` (`src/lib/permissions.ts`, `src/components/PermissionDialog.tsx`, `src/lib/voicePopupClicker.ts`):**
   - `PermissionDialog` rejestruje callback w `registerPendingConsentDismiss()` i nie otwiera drugiego nasłuchu mikrofonu, gdy `currentVoiceOwner() === "live"`.
   - `LiveOverlay` (`gemini` i `jarvis-live`) oraz `voiceLoop.ts` przechwytują wypowiedź użytkownika i natychmiast wywołują `tryResolveInAppPopupByVoice()`, klikając przycisk zgody.
3. **Zewnętrzny klikacz okien dialogowych OS/Android (`voicePopupClicker.ts`, `voice_confirm_popup`, `omniReflex.ts`, `Dual-Cortex accept_popup`):**
   - Wypowiedzi *„potwierdzam”*, *„akceptuj”*, *„kliknij akceptuj”* bez oczekującego biletu w serwerze uruchamiają przeszukanie `AT-SPI2` na Ubuntu (lub `Accessibility`/`ADB` na Androidzie) pod kątem przycisków `Akceptuj` / `Zezwól` / `Potwierdź` / `Zatwierdź` / `Tak` / `OK` / `Accept` / `Allow` / `Confirm` i klikają cel automatycznie.
   - Twardy bezpiecznik `RiskGuard`: okna haseł (`isPassword`), 2FA i Polkit/Keyring pozostają bezwzględnie zablokowane przed automatycznym kliknięciem.
4. **Rozszerzone narzędzia głosowe na desktopie (`src/lib/liveVoice.ts`):** udostępniono `voice_confirm_popup` globalnie (mieszcząc się w limicie `62` narzędzi mobilnych) oraz `dual_cortex_execute`, `dual_cortex_handoff`, `antigravity_k53_run`, `system_terminal`, `desktop_hotkey`, `desktop_type`, `desktop_click` na desktopie.
