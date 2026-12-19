# Dobór temperatur i retrakcji PLA/PETG/ASA

Kalibracja profilu drukarskiego dla filamentów PLA, PETG i ASA poprzez doboru optymalnych temperatury ekstruzji, retrakcji i prędkości druku.

## Procedura wykonania
- Wykonaj wieżę temperaturową dla badanego filamentu w zakresie ±20 °C od wartości producenta.
- Zmierz masę próbek retrakcji (0–6 mm) i wybierz minimalną wartość eliminującą nitkowanie.
- Ustaw prędkość druku warstwy zewnętrznnej i mostkowania na podstawie testu obrysu.
- Zapisz wygenerowany profil w slicerze i potwierdź powtarzalność na trzech kolejnych wydrukach kontrolnych.

## Kryterium sukcesu
Druk testowy wykazuje brak defectów typu stringing, oozing ani layer shifting przy zachowanej dokładności wymiarowej ±0,1 mm.

## Bezpieczeństwo
- Poziom ryzyka: `LOCAL_REVERSIBLE`
- Umiejętność sprzętowa: wymaga potwierdzonego połączenia fizycznego przed sterowaniem.
- Zero automatycznych operacji finansowych, destrukcyjnych ani na sieci 230 V AC.
