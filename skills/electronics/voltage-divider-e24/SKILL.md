# Dobór dzielnika napięcia DC z szeregu E24

> Kategoria: `electronics` | ID: `electronics/voltage-divider-e24` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Przeskalować napięcie pomiarowe do bezpiecznego zakresu wejścia ADC (np. `12 V → 3.3 V` dla ESP32) z dobrą impedancją i niskim błędem.

## Procedura krok po kroku
1. Określ `V_in(max)` (z zapasem np. `14.8 V` dla instalacji samochodowej/aku 12 V!) oraz bezpieczne `V_adc(max)` (np. `3.0 V` dla ESP32).
2. Oblicz wymagany stosunek `k = V_out / V_in = R2 / (R1 + R2)`.
3. Dobierz `R1` i `R2` z szeregu `E24` tak, by prąd dzielnika był ≥ 10× większy od prądu upływu ADC, ale ≤ 1 mA przy pracy na baterii.
4. Policz moc rozpraszaną na każdym rezystorze (`P = V² / R`) i zachowaj min. 2× zapas mocy obudowy.
5. Opcjonalnie dodaj równoległy kondensator `10–100 nF` na `R2` (filtr RC + magazyn ładunku dla SAR ADC) oraz diodę Zenera/Schottky jako zabezpieczenie.

## Kluczowe wzory i parametry graniczne
`V_out = V_in * R2 / (R1 + R2)`; `I = V_in / (R1 + R2)`; `f_c = 1 / (2π * (R1||R2) * C)`.

## Komendy / narzędzia
Użyj kalkulatora `power.voltage_divider` z `src/lib/powerToolkit.ts`.

## Bezpieczeństwo i RiskGuard
Zawsze uwzględniaj najwyższe możliwe napięcie zasilania (np. ładowanie akumulatora 14.4 V zamiast nominalnych 12 V).

## Kryteria odbioru (Definition of Done)
- Para rezystorów z szeregu E24, rzeczywiste `V_out`, błąd %, pobór prądu (mA) i rozpraszana moc (mW).
