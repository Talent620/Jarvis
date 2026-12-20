# Skalowanie i kompresja obrazów pod WWW (WebP / PNG)

> Kategoria: `multimedia` | ID: `multimedia/image-resize-webp` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Zmniejszyć wagę obrazów i zrzutów ekranu pod strony internetowe lub modele wizyjne VL bez widocznej utraty czytelności.

## Procedura krok po kroku
1. Odczytaj wymiary i rozmiar oryginału (`identify plik.png` z ImageMagick).
2. Dla modeli wizyjnych (np. `nemotron-3.5-super-vl-120b-a12b`): zachowaj min. `64×64` i optymalną szerokość `1024–1280 px` (czytelny tekst OCR).
3. Dla stron WWW (ImPULS Akademia): skaluj do maksymalnej wyświetlanej szerokości (np. `1200 px` hero, `640 px` karta) i konwertuj do WebP (`q=82`).
4. Usuń zbędne metadane EXIF/GPS (`-strip`) dla ochrony prywatności.
5. Porównaj wagę przed/po i upewnij się, że obraz nie jest zniekształcony (zachowaj proporcje `>`).

## Kluczowe wzory i parametry graniczne
Współczynnik kompresji: `ratio = (1 - size_out / size_in) * 100%`.

## Komendy / narzędzia
`convert input.png -strip -resize '1280x1280>' -quality 82 output.webp`

## Bezpieczeństwo i RiskGuard
Nie usuwaj automatycznie oryginalnych zdjęć z folderu użytkownika — zapisuj kopie z sufiksem `.webp`.

## Kryteria odbioru (Definition of Done)
- Obraz z poprawnymi proporcjami, bez metadanych GPS i z mierzalnym zmniejszeniem rozmiaru.
