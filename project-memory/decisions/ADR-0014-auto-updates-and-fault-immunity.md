# ADR-0014: Automatyczne Aktualizacje w Tle i Wielowarstwowa Tarcza Odporności (Fault Immunity)

- **Status:** proposed
- **Data:** 2026-12-06
- **Autor:** antigravity
- **Zakres:** `src/types.ts`, `src/lib/store.ts`, `src/lib/updater.ts`, `src/lib/liveUpdate.ts`, `src/lib/autoUpdater.ts`, `src/lib/faultShield.ts`, `src/lib/errorDoctor.ts`, `src/main.tsx`, `src/components/ErrorBoundary.tsx`, `src/App.tsx`, `src/components/UpdateModal.tsx`, `src/components/Settings.tsx`, `electron/updater-native.cjs`, `electron/main.cjs`, `electron/preload.cjs`, `src/lib/desktop.ts`, `live-voice/server.mjs`, `forge/server.mjs`, `site-os/server.mjs`, `scripts/jarvis-dual-cortex.sh`, `tests/autoUpdateAndFaultImmunity.test.ts`

## Kontekst i Zidentyfikowane Ryzyka
1. **Ręczne i podatne na limity aktualizacje:** Sprawdzenie wydań wykonywało się tylko raz (8 s po starcie), nie wysyłało `ETag` (`If-None-Match`), nie pobierało automatycznie instalatora / manifestu SHA-256 w Electronie ani nie podmieniało aktywnego `.AppImage` atomowo w tle. Na telefonie (Capacitor) brakowało bezpiecznika pętli powrotnej dla wadliwej paczki OTA (`OTA_FAILED_KEY`), a aktualizacja Web nie pilnowała stanu bezczynności przed przeładowaniem.
2. **Szum runtime i wygasłe chunki:** Zwykłe przerwania zapytań (`AbortError`, barge-in) oraz błędy `ResizeObserver` wywoływały globalne toasty i zafałszowywały metryki niezawodności, natomiast wdrożenie nowej wersji mogło powodować `ChunkLoadError` bez automatycznego odświeżenia z blokadą pętli.
3. **Odporność pamięci i procesów Node/Electron:** Uszkodzony JSON w `localStorage` przepadał po cichu bez próby odzysku z kopii `.bak`; `QuotaExceededError` nie zwalniał ulotnych kluczy cache; brakowało globalnych strażników `render-process-gone`, `did-fail-load`, `clientError` oraz ochrony demonów Node przed błędami rozłączonych gniazd (`EPIPE` / `ECONNRESET`).

## Decyzja
1. **Autonomiczne aktualizacje w tle (`autoUpdater.ts`, `updater.ts`, `liveUpdate.ts`, `updater-native.cjs`):**
   - Cache `ETag` (`304 Not Modified`) i bezpieczny fallback cache przy `403`/`429` w `checkForUpdate()`, z obejściem webowych blokad CORS przez natywny most Electrona (`fetchReleaseJson`) oraz transport Capacitor.
   - Natywny downloader Electron automatycznie pobiera oczekiwaną sumę `SHA-256` z manifestu platformy (`linux.json`, `windows.json`, `bundle.json`), zachowuje warunek `dl.verifiedSha256 === true`, weryfikuje sumę powtórnie przed uruchomieniem (ochrona TOCTOU) i na Linuksie potrafi atomowo podmienić `.AppImage` z zachowaniem kopii `.bak` i weryfikacją nagłówka ELF (`\x7fELF`).
   - Koordynator `autoUpdater.ts` odpytuje wydania co 30 min (oraz po powrocie sieci/widoczności), pobiera w tle i finalizuje wdrożenie wyłącznie w stanie bezczynności (`isJarvisIdleForUpdate`) po uprzednim zrzucie `store.flushNow()`.
   - Anti-brick loop breaker w `liveUpdate.ts` oznacza wersję OTA cofniętą podczas startu jako zablokowaną przed ponowną automatyczną instalacją.
2. **Wielowarstwowa Tarcza Odporności (`faultShield.ts`, `store.ts`, `errorDoctor.ts`, Electron + serwery Node):**
   - Filtrowanie niegroźnych błędów (`AbortError` / `ResizeObserver`), `lazyWithRetry`, automatyczna naprawa wygasłych chunków `recoverFromStaleChunk` z blokadą pętli 45 s oraz automatyczny reset bezpiecznika dostawców przy serii błędów sieci.
   - `Store`: kwarantanna uszkodzonego JSON (`.corrupt`), odzyskiwanie ustawień z kopii `.bak`, jednoetapowe zwalnianie ulotnych cache przy `QuotaExceededError` i synchronicznie oczekujące `flushNow()`.
   - Electron `main.cjs`: rotowany `crash-shield.log` z redakcją sekretów, automatyczne przywracanie po `render-process-gone` / `did-fail-load` z limitem restartów.
   - Demony `live-voice`, `forge`, `site-os`: obsługa `clientError` oraz ignorowanie rozłączonych gniazd (`EPIPE` / `ECONNRESET` / `ERR_STREAM_WRITE_AFTER_END`) w `unhandledRejection` i `uncaughtException`.

## Konsekwencje
- **Pozytywne:** Aktualizacje działają automatycznie i bezpiecznie bez przerywania aktywnej rozmowy czy generowania odpowiedzi, przy zachowaniu pełnej zgodności wstecznej z Chrome 79 / ES2019 oraz wszystkimi istniejącymi testami bezpieczeństwa i audytu.
- **Uwaga operacyjna:** Automatyczna podmiana `.AppImage` w miejscu wymaga uruchamiania JARVIS-a z zapisywalnej lokalizacji (np. `~/Aplikacje/JARVIS.AppImage`); w przeciwnym razie plik ląduje w `~/Pobrane` gotowy do 1-klikowego uruchomienia.
