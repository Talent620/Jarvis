# Bezpieczne wstępne wypełnianie formularzy (Dry-Run)

> Kategoria: `browser` | ID: `browser/form-prefill-dryrun` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Wypełnić formularz na stronie WWW i zweryfikować wszystkie pola przed zatwierdzeniem — bez nieautoryzowanej wysyłki, płatności ani publikacji.

## Procedura krok po kroku
1. Zbuduj mapę pól (`label → value → expectedType`) i sprawdź, czy nie zawiera pól haseł, kart płatniczych ani kodów 2FA.
2. Wypełniaj pola selektorami semantycznymi (`getByLabel`), po każdym kroku odczytując `inputValue()` w celu weryfikacji.
3. Sprawdź komunikaty walidacji po stronie klienta (`aria-invalid="true"`, `.error`, `:invalid`).
4. Zatrzymaj procedurę **przed** kliknięciem przycisku `Wyślij`, `Kup`, `Zapłać` lub `Opublikuj`.
5. Zrób zrzut ekranu podglądu (`dry-run`) i poproś właściciela o końcowe potwierdzenie akcji zewnętrznej.

## Kluczowe wzory i parametry graniczne
Stan gotowości = `all(required_fields_filled) && no(validation_errors) && !has_payment_or_password_touch`.

## Komendy / narzędzia
Użyj `browser_operator` w trybie `dryRun: true`.

## Bezpieczeństwo i RiskGuard
Operacje finansowe (`FINANCIAL`), wysyłka wiadomości i publikacje wymagają jawnego `User Approval Gate`.

## Kryteria odbioru (Definition of Done)
- Wszystkie pola wypełnione i zweryfikowane, 0 błędów walidacji, brak wysłania bez zgody właściciela.
