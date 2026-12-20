# Budżet termiczny PCB i dobór ścieżek prądowych (IPC-2221)

> Kategoria: `electronics` | ID: `electronics/pcb-thermal-budget` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Dobrać szerokość ścieżek miedzianych i obliczyć przyrost temperatury elementów mocy (MOSFET, dioda Schottky, regulator liniowy).

## Procedura krok po kroku
1. Wyznacz prąd ciągły `I_max` oraz prąd impulsowy i grubość folii miedzianej (`1 oz = 35 µm` lub `2 oz = 70 µm`).
2. Oblicz minimalną szerokość ścieżki dla przyrostu `ΔT = 10°C` lub `20°C` (dla warstw wewnętrznych szerokość jest ~2× większa niż zewnętrznych).
3. Policz straty przewodzenia `P_cond = I² * R_DS(on)` (uwzględnij wzrost `R_DS(on)` w wysokiej temperaturze — mnożnik ok. `1.5×` przy 100°C!).
4. Sprawdź temperaturę złącza `T_j = T_amb + P_total * R_θJA` i utrzymaj bezpieczny zapas co najmniej `25°C` poniżej `T_j(max)`.
5. Gdy `ΔT` przekracza budżet: poszerz ścieżkę, dodaj przelotki termiczne (`thermal vias`), pole masy (pour) lub radiator.

## Kluczowe wzory i parametry graniczne
IPC-2221: `I = k * ΔT^0.44 * A^0.725` (`k = 0.048` zewnętrzna, `0.024` wewnętrzna, `A` w `mil²`); `T_j = T_amb + P * R_θJA`.

## Komendy / narzędzia
Użyj wbudowanego narzędzia `power.pcb_trace_width` z `src/lib/powerToolkit.ts`.

## Bezpieczeństwo i RiskGuard
Oznaczaj każdy projekt jako propozycję inżynieryjną do weryfikacji pomiarowej; zakaz bezpośredniej ingerencji w 230 V AC.

## Kryteria odbioru (Definition of Done)
- Wyznaczona szerokość ścieżki (mm), straty mocy (W), szacowane `T_j` i zalecenia chłodzenia.
