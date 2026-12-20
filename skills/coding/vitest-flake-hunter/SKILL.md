# Diagnoza i usuwanie niestabilnych testów (Vitest)

> Kategoria: `coding` | ID: `coding/vitest-flake-hunter` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Wyeliminować błędy zależne od kolejności testów, wycieków singletonów, zegara ściennego lub wyścigów asynchronicznych.

## Procedura krok po kroku
1. Odtwórz problem uruchamiając podejrzany plik kilkukrotnie oraz w pełnej puli równoległej (`npx vitest run <plik>`).
2. Sprawdź współdzielony stan globalny między testami: `localStorage`, singletony (`store`, `credentialVault`), timery i mocki sieci.
3. Dodaj deterministyczny reset stanu w `beforeEach` / `afterEach` (np. `vi.useRealTimers()`, `clearTurnTaint()`, reset cache).
4. Zastąp sztywne `sleep()` warunkowym oczekiwaniem (`vi.waitFor` / `await promise`) oraz wyizoluj prawdziwe zapytania WAN w trybie `VITEST`.
5. Potwierdź stabilność pełnym przebiegiem `npm test` bez protezy `--maxWorkers=1`.

## Kluczowe wzory i parametry graniczne
Współczynnik flakiness: `F = failed_runs / total_identical_runs` (cel: `F = 0 / 5`).

## Komendy / narzędzia
`npx vitest run tests/<nazwa>.test.ts`
`npm test`

## Bezpieczeństwo i RiskGuard
Nigdy nie osłabiaj asercji ani nie używaj `.skip` tylko po to, aby test przestał być czerwony.

## Kryteria odbioru (Definition of Done)
- Pełny zestaw `npm test` przechodzi 100% stabilnie bez `--maxWorkers=1`.
