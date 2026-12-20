# Kompresja klipów ekranu (MP4 H.264 / niski narzut CPU)

> Kategoria: `multimedia` | ID: `multimedia/screen-clip-compress` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Szybko skompresować nagranie ekranu do lekkiego MP4 odtwarzalnego na każdym telefonie (w tym starszych Androidach).

## Procedura krok po kroku
1. Ustaw kodek `libx264`, profil `yuv420p` (pewna kompatybilność na telefonach/przeglądarkach) oraz flagę `-movflags +faststart`.
2. Dla nagrań UI/tekstu użyj `-crf 24 -preset veryfast` — na `i5-3570S` bez GPU zachowuje równowagę między szybkością a ostrością.
3. Jeśli dźwięk nie jest potrzebny (GIF-like demo), użyj `-an`, oszczędzając pasmo.
4. Przeskaluj szerokość do `1280 px` zachowując liczbę parzystą wymiarów (`scale=1280:-2`).
5. Sprawdź rozmiar końcowy i poprawność odtwarzania pierwszych sekund.

## Kluczowe wzory i parametry graniczne
Przybliżony bitrate dla tekstu 1080p/30fps: `0.8–2.0 Mb/s` przy `CRF 23–25`.

## Komendy / narzędzia
`ffmpeg -y -i raw.mp4 -vf "scale=1280:-2" -c:v libx264 -preset veryfast -crf 24 -pix_fmt yuv420p -movflags +faststart out.mp4`

## Bezpieczeństwo i RiskGuard
Nie uruchamiaj ciężkiego kodowania podczas kompilacji `vite build` ani rozmowy głosowej.

## Kryteria odbioru (Definition of Done)
- Lekki plik MP4 (`yuv420p`, `faststart`), ostry tekst na nagraniu i brak zacięć.
