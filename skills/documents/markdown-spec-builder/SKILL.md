# Budowa specyfikacji technicznej w Markdown

> Kategoria: `documents` | ID: `documents/markdown-spec-builder` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Stworzyć zwięzły, jednoznaczny dokument architektury/zadania nadający się bezpośrednio do realizacji przez zespół i agentów.

## Procedura krok po kroku
1. Zdefiniuj cel, zakres (`W zakresie` / `Poza zakresem`) oraz twarde ograniczenia sprzętowe i bezpieczeństwa.
2. Opisz kontrakty danych i API (struktury JSON/TypeScript, kody błędów, limity czasu i pamięci).
3. Rozbij wdrożenie na kolejne bramki (`P0 → Pn`) z konkretnymi komendami weryfikacyjnymi.
4. Dodaj tabelę ryzyk oraz jawne kryteria odbioru (`Definition of Done`) i stany uczciwe (`IMPLEMENTED`, `TESTED`, `PARTIAL`, `SIMULATED`, `BLOCKED`).
5. Unikaj pustych ogólników — każdy akapit musi nieść mierzalny fakt, kontrakt lub komendę.

## Kluczowe wzory i parametry graniczne
Kompletność specyfikacji: każdy wymóg ma parę `(implementacja, test weryfikacyjny)`.

## Komendy / narzędzia
Walidacja linków lokalnych w repo i przegląd `git diff`.

## Bezpieczeństwo i RiskGuard
Nie wklejaj rzeczywistych kluczy API, tokenów OAuth ani haseł — używaj wyłącznie nazw zmiennych (`NVIDIA_API_KEYS`).

## Kryteria odbioru (Definition of Done)
- Specyfikacja czytelna bez dodatkowych wyjaśnień ustnych, z jawnymi bramkami testowymi.
