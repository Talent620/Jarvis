# Audyt unit economics (CAC, LTV, Payback, Marża)

> Kategoria: `business` | ID: `business/unit-economics-check` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Ocenić rentowność pozyskiwania klienta i skalowalność kampanii reklamowych w oparciu o rzeczywiste liczby z systemu.

## Procedura krok po kroku
1. Pobierz rzeczywisty przychód netto, koszt zmienny (COGS), koszt reklamy (AdSpend) oraz liczbę nowych klientów.
2. Oblicz średnią wartość zamówienia (AOV), marżę brutto na kliencie i koszt pozyskania (CAC).
3. Oszacuj LTV dla horyzontu 12 miesięcy z ostrożnym założeniem retencji (oznacz jawnie estymacje vs fakty!).
4. Porównaj relację `LTV / CAC`: `< 1.5` = strata/ryzyko, `1.5–3.0` = akceptowalne, `> 3.0` = gotowe do kontrolowanego skalowania.
5. Oblicz czas zwrotu kosztu pozyskania (CAC Payback w miesiącach) — powyżej 12 mies. sygnalizuj ryzyko płynności.

## Kluczowe wzory i parametry graniczne
`CAC = AdSpend / NewCustomers`; `LTV = AOV * Margin% * PurchasesPerCustomer`; `Payback = CAC / MonthlyGrossMargin`.

## Komendy / narzędzia
Użyj `power.unit_economics` oraz `impuls_bi_report` (tylko odczyt danych).

## Bezpieczeństwo i RiskGuard
Polityka AdBot 4.0 pozostaje `PAUSED / LOCAL_ONLY` — nigdy nie zwiększaj budżetu reklam bez jawnej zgody.

## Kryteria odbioru (Definition of Done)
- Raport tabelaryczny CAC, LTV, LTV/CAC, Payback oraz jasne oddzielenie faktów od założeń.
