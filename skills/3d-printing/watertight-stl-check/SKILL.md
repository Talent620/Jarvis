# Kontrola szczelności siatki STL przed drukiem

Weryfikacja szczelności i poprawności topologicznej modelu STL przed rozpoczęciem druku 3D w celu zapobieżenia błędom geometrii.

## Procedura wykonania
- Załaduj plik STL w programie do naprawy siatek i uruchom automatyczną detekcję dziur.
- Wypełnij lub zamknij wszystkie wykryte niecięcia i znormalizuj kierunek normalnych ścianek.
- Sprawdź minimalną grubość ścianek względem dyspozycji drukarki i popraw event. miejsca poniżej progu.
- Wyeksportuj naprawiony model i porównaj objętość oraz bounding box z oryginałem.

## Kryterium sukcesu
Model przechodzi wszystkie testy manifoldowości: brak otwartych krawędzi, brak kolizji ścianek, objętość zamknięta i dodatnia.

## Bezpieczeństwo
- Poziom ryzyka: `LOCAL_REVERSIBLE`
- Umiejętność sprzętowa: wymaga potwierdzonego połączenia fizycznego przed sterowaniem.
- Zero automatycznych operacji finansowych, destrukcyjnych ani na sieci 230 V AC.
