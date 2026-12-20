# Kontrola idempotentności webhooków (n8n / płatności / CRM)

> Kategoria: `automation` | ID: `automation/webhook-idempotency-check` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zapobiec podwójnemu wykonaniu operacji (np. zduplikowanym fakturom, mailom lub leadom) przy powtórzeniach HTTP z sieci.

## Procedura krok po kroku
1. Wymagaj unikalnego nagłówka `Idempotency-Key` lub deterministycznego klucza `SHA-256(source + eventId + timestamp)`.
2. Zapisz przetworzone klucze w trwałym rejestrze z TTL (min. 24 h) w transakcji atomowej przed wysłaniem odpowiedzi `200 OK`.
3. Zweryfikuj podpis kryptograficzny HMAC (`timingSafeEqual`) i tolerancję zegara (`±5 min`) przeciw atakom replay.
4. Przy powtórzonym żądaniu zwróć `200 OK` z tym samym identyfikatorem wyniku bez ponownego wywoływania efektów ubocznych.
5. Loguj kody błędu i czasy odpowiedzi, redagując tokeny `Authorization` i nagłówki `Cookie`.

## Kluczowe wzory i parametry graniczne
Weryfikacja czasu stałego: `crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))`.

## Komendy / narzędzia
Test powtórzenia: `curl -X POST -H 'Idempotency-Key: test-001' -H 'Content-Type: application/json' -d '{"ping":1}' http://127.0.0.1:5678/webhook/test`

## Bezpieczeństwo i RiskGuard
Endpointy zewnętrzne bez weryfikacji tokenu/HMAC działają w trybie fail-closed (`401`).

## Kryteria odbioru (Definition of Done)
- Dwukrotne wysłanie identycznego payloadu tworzy dokładnie 1 efekt w bazie/CRM i 2 odpowiedzi `200`.
