# Audyt G-code (temperatury, limity osi, ruchy G28)

Audyt wygenerowanego pliku G-code pod kątem bezpieczeństwa: temperatur, limitów osi, ruchów G28 i potencjalnych kolizji.

## Procedura wykonania
- Wczytaj G-code do analizatora i zweryfikuj czy temperatury grzań nie przekraczają maks. wartości dla hotend i stołu.
- Przeanalizuj współrzędne G0/G1 pod kątem wyjścia poza zakres osi X, Y, Z zdefiniowany w firmware.
- Wyszukaj rozkazy G28/G29 occurring between layers and confirm they are intentional re-homing moves.
- Zweryfikuj sekwencję M104/M109/M140/M190 pod kątem bloków grzania i ryzyka zimnego ekstrudowania.

## Kryterium sukcesu
Plik G-code nie zawiera przekroczeń temperatur, wyjazdów poza pole robocze ani nieautoryzowanych ruchów osi Z podczas druku warstw.

## Bezpieczeństwo
- Poziom ryzyka: `LOCAL_REVERSIBLE`
- Umiejętność sprzętowa: wymaga potwierdzonego połączenia fizycznego przed sterowaniem.
- Zero automatycznych operacji finansowych, destrukcyjnych ani na sieci 230 V AC.
