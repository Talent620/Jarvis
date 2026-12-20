# Budżet energetyczny ESP32 Deep Sleep i czas pracy na baterii

> Kategoria: `iot` | ID: `iot/esp32-deep-sleep-budget` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Obliczyć realny czas pracy węzła bateryjnego ESP32 (Li-Ion / LiFePO4) uwzględniając fazę uśpienia, budzenia Wi-Fi/MQTT i straty regulatora.

## Procedura krok po kroku
1. Zmierz lub wpisz prądy w 3 stanach: `I_sleep` (np. 10–150 µA z LDO), `I_meas` (odczyt czujnika ~40 mA), `I_tx` (Wi-Fi/MQTT ~160–240 mA).
2. Wyznacz dokładne czasy trwania w jednym cyklu `T_cycle` (`t_sleep`, `t_meas`, `t_tx`, zwykle najwięcej energii zjada rękojeść Wi-Fi/DHCP!).
3. Ustaw statyczne IP lub krótkie połączenie ESP-NOW, aby skrócić `t_tx` z `3–5 s` do `< 0.5 s`.
4. Uwzględnij realną sprawność baterii (derating `0.8` dla Li-Ion i spadku temperatury) oraz samorozładowanie.
5. Wyłącz nieużywane peryferia (BT, ADC przed snem) i zweryfikuj dobór LDO o niskim prądzie spoczynkowym (`I_q < 5 µA`).

## Kluczowe wzory i parametry graniczne
`I_avg = (I_sleep*t_sleep + I_meas*t_meas + I_tx*t_tx) / T_cycle`; `Czas_h = (C_mAh * 0.8) / I_avg_mA`.

## Komendy / narzędzia
Użyj `power.battery_runtime` w `src/lib/powerToolkit.ts`.

## Bezpieczeństwo i RiskGuard
Dla ogniw Li-Ion zawsze wymagaj zabezpieczenia BMS/TP4056 i unikaj przekraczania 3.6 V na pinach ESP32.

## Kryteria odbioru (Definition of Done)
- Średni prąd `I_avg`, szacowany czas pracy w dniach, udział procentowy Wi-Fi vs Deep Sleep i 2 optymalizacje.
