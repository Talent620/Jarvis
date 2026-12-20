# Normalizacja głośności audio i przygotowanie pod TTS/ASR (FFmpeg)

> Kategoria: `multimedia` | ID: `multimedia/audio-loudnorm-ffmpeg` | Standard: **JARVIS 7.0 Expert Skill**

## Cel operacyjny
Wyrównać poziom głośności nagrań (EBU R128) lub przekonwertować dowolny plik audio do `16 kHz mono WAV` dla szybkiej transkrypcji ASR.

## Procedura krok po kroku
1. Odczytaj parametry źródła (`ffprobe -v error -show_entries stream=codec_name,sample_rate,channels,duration`).
2. Dla transkrypcji STT (NVIDIA Omni Audio / Whisper) konwertuj do mono `16000 Hz`, `pcm_s16le` w `/dev/shm/jarvis-runtime`.
3. Dla publikacji wideo/podcastu zastosuj filtr `loudnorm=I=-16:TP=-1.5:LRA=11`.
4. Zweryfikuj brak przesterowania (`max_volume < 0 dB`) oraz usuń plik tymczasowy po zakończeniu.
5. Unikaj jednoczesnego uruchamiania wielu instancji `ffmpeg` na 4-rdzeniowym `i5-3570S`.

## Kluczowe wzory i parametry graniczne
Docelowy poziom mowy: `-16 LUFS` (mono/mobile) lub `-14 LUFS` (YouTube/web), szczyt `True Peak <= -1.5 dBTP`.

## Komendy / narzędzia
`ffmpeg -y -i input.webm -ar 16000 -ac 1 -c:a pcm_s16le /dev/shm/jarvis-runtime/asr.wav`
`ffmpeg -i input.wav -af loudnorm=I=-16:TP=-1.5:LRA=11 -ar 24000 out.mp3`

## Bezpieczeństwo i RiskGuard
Nie nadpisuj oryginalnego pliku źródłowego — zawsze zapisuj do nowego pliku wynikowego.

## Kryteria odbioru (Definition of Done)
- Poprawny plik docelowy zweryfikowany przez `ffprobe`, bez przesteru, posprzątany `/dev/shm`.
