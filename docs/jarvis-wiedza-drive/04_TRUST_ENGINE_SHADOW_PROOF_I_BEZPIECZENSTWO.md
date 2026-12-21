# 04 — Trust Engine, SHADOW-PROOF i bezpieczeństwo JARVIS 7.0

System bezpieczeństwa JARVIS 7.0 łączy wysoką autonomię codziennej pracy z twardymi granicami ochronnymi, które chronią klucze API, prywatność użytkownika i spójność środowiska Ubuntu.

## Trust Engine i pamięć negatywna (`src/lib/omni/trustEngine.ts`)
- Każda próba rozwiązania problemu w trybie zaawansowanym (`DEEP_TOURNAMENT`) jest oparta na **kontrakcie zadania**: cel, ograniczenia, kryteria sukcesu, diff/plan, logi i trafienia z pamięci negatywnej.
- **Limit zapętlenia = 2 próby:** po dwóch nieudanych podejściach na tej samej hipotezie JARVIS blokuje trzecią identyczną próbę i wymaga nowej hipotezy opartej na faktach z logu lub testu.
- **Pamięć negatywna (`jarvis_neg_knowledge.sqlite`):** błędy, które już raz się zdarzyły (np. martwe ID modelu, błędna konfiguracja flag, niezgodność pakowania `app.asar`), są zapamiętywane i podpowiadane podczas kolejnych diagnoz.

## Izolacja sekretów (Zero-Renderer-Leak)
1. **Proces główny Electrona:** surowe klucze z `~/.config/jarvis/.env` pozostają po stronie procesu głównego i są wstrzykiwane wyłącznie przez mostek proxy; renderer otrzymuje wyłącznie metadane (`hasKey`, `maskedHint`, `status`).
2. **Procesy potomne:** każde wywołanie systemowe przez `spawn` / `execFile` w `linux-system.cjs`, `launch-app.cjs`, `browser-operator.cjs` i `doc-brain-fts5.cjs` korzysta z `buildSanitizedChildEnv()`, które usuwa zmienne `*_API_KEY`, `*_TOKEN`, `*_SECRET`, `*_PASSWORD`.
3. **Scrubber logów:** `sanitizeFailReason()` maskuje zarówno typowe prefiksy kluczy dostawców chmurowych i tokenów OAuth, jak i dokładne podciągi sekretów załadowanych w pamięci.
4. **Higiena Git i eksportów:** `npm run scan:secrets` oraz eksporter `scripts/export-for-gemini-drive.mjs` blokują jakiekolwiek archiwizowanie `.env`, `.jvault`, `.sqlite`, `.keystore` i wartości kluczy.

## Ochrona prywatności i treści z zewnątrz (`computerUseShield.ts`)
- Wszystkie dane ze stron WWW, wyników wyszukiwania i zrzutów ekranu są oznaczane jako niezaufane obserwacje (`UNTRUSTED_OBSERVATION`) przed przekazaniem do modelu.
- Przy kontekście sytuacyjnym wycinane są okna menedżerów haseł, bankowości, logowania OAuth oraz pliki z kluczami środowiskowymi.

## Kwarantanna kluczy API (`BILLING_QUARANTINE`) i failover
- Błędy chwilowe (`429`, `502`, `503`, `504`, timeout) uruchamiają krótki cooldown i rotację round-robin.
- Błędy `402 Payment Required` / `403 Forbidden` przenoszą klucz do kwarantanny sesyjnej do czasu zmiany skrótu klucza lub ręcznego re-testu, aby aplikacja nie marnowała czasu na martwe konta.
- `410 Gone` automatycznie mapuje wycofany model na aktualny zamiennik z katalogu.

## Bezpieczeństwo OAuth Google
Pliki `~/.config/jarvis/google-oauth-client.json` oraz `~/.config/jarvis/colab_token.json` mają uprawnienia `0600`. W trybie Google Consent *Testing* `refresh_token` może wymagać odnowienia po 7 dniach, dlatego w razie błędu `401` JARVIS czytelnie informuje o konieczności ponownego połączenia konta Google.
