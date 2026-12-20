# Dobór i derating zasilacza DC (24 V / 12 V / 5 V)

> Kategoria: `workshop` | ID: `workshop/power-supply-derating` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Dobrać zasilacz o odpowiednim zapasie mocy i tętnień dla warsztatu, oświetlenia, silników DC lub drukarki 3D.

## Procedura krok po kroku
1. Zsumuj maksymalny prąd wszystkich odbiorników pracujących jednocześnie (np. stół grzejny + hotend + silniki + elektronika).
2. Zastosuj współczynnik bezpieczeństwa (**derating**): dla zasilaczy impulsowych pracujących ciągle celuj w obciążenie `≤ 70–80%` mocy znamionowej (zapas `+25–40%`).
3. Dla obciążeń indukcyjnych (silniki DC, przekaźniki, elektromagnesy) uwzględnij prąd rozruchowy (`3–6×` prądu nominalnego) i dodaj diody zwrotne `flyback`.
4. Dobierz przekrój przewodów tak, by spadek napięcia przy `I_max` nie przekraczał `2–3%` (np. `< 0.35 V` dla instalacji `12 V`).
5. Zapewnij właściwą wentylację, bezpiecznik topikowy lub polimerowy (`PTC`) odpowiednio dobrany do przewodu oraz uziemienie `PE` dla metalowej obudowy.

## Kluczowe wzory i parametry graniczne
`P_psu >= 1.3 * P_load_max`; spadek napięcia przewodu miedzianego: `ΔU = (2 * L * I * 0.0175) / S_mm2`.

## Komendy / narzędzia
Użyj `power.convert_units` / kalkulatora w `src/lib/powerToolkit.ts`.

## Bezpieczeństwo i RiskGuard
Przy połączeniach strony sieciowej 230 V AC korzystaj wyłącznie z gotowych, certyfikowanych zasilaczy z osłoniętymi zaciskami; modyfikacje sieciowe zleć elektrykowi z uprawnieniami SEP.

## Kryteria odbioru (Definition of Done)
- Obliczona moc `P_psu`, przekrój przewodów (mm²), dobór bezpiecznika i potwierdzony spadek napięcia `< 3%`.
