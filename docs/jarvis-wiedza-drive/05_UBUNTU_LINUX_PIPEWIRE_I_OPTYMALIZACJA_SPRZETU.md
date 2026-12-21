# 05 — Ubuntu Linux, PipeWire i optymalizacja sprzętu

JARVIS 7.0 jest zestrojony do rzeczywistej pracy na systemie Ubuntu Linux (LXQt / Openbox / X11, `DISPLAY=:0`) z ochroną pamięci RAM, nośnika systemowego oraz zintegrowanego układu graficznego.

## Kluczowe zasady sprzętowe i wydajnościowe
1. **Weryfikacja flag CPU (ochrona przed `SIGILL`):** na procesorach bez `AVX2` (np. starszy Core i5-3570S) lokalne binarki AI i audio nie mogą być uruchamiane na ślepo — system wykrywa brak `AVX2` i stosuje łagodny fallback zamiast zawieszać aplikację.
2. **Ochrona dysku / nośnika USB 3.0 przez `/dev/shm`:** pliki tymczasowe audio WAV/ASR, zrzuty robocze i logi żywej sesji (`/dev/shm/jarvis-runtime/jarvis-live.log`) trafiają do RAM (`tmpfs` z uprawnieniami `0700`) zamiast obciążać nośnik systemowy.
3. **Brak ciężkiego `backdrop-filter: blur` i zakaz `in oklab` w CSS:** w całym `src/styles/` utrzymywane jest **0 aktywnych filtrów blur** oraz brak interpolacji kolorów `in oklab` / `in oklch`, które w software Skia (`Electron 33` bez sprzętowej akceleracji GPU) powodują błąd zamiany kanałów BGR (granat → brąz) oraz spadek płynności klatek.
4. **Ochrona wątku głównego UI:** `React.lazy` dla ciężkich modułów, dynamiczne importy silników w `tools.ts` i `capabilityGateway.ts` oraz izolacja layoutu (`contain: layout paint`).
5. **Testy z małą równoległością:** w środowisku 8 GB RAM testy Vitest i Playwright należy uruchamiać oszczędnie (`maxWorkers: 1`–`2`), bez jednoczesnego budowania Vite i ciężkiej inferencji lokalnej.

## Audio PipeWire i zestaw `Jabra Link 370`
- Ciągły strumień wejściowy z buforem `Float32PreRollRingBuffer` (`560 ms`) eliminuje ciągłe otwieranie/zamykanie mikrofonu i renegocjację profilu Bluetooth/USB HFP/A2DP.
- Downsampling `48 kHz → 16 kHz` odbywa się lokalnie w pamięci i koduje gotowy `RIFF/WAVE` dla rozpoznawania mowy.

## Usługi systemowe i diagnostyka (`systemd --user`)
- **`jarvis-live.service`:** serwer głosowy i baza SQLite pamięci negatywnej na porcie `:3230`.
- **`jarvis-desktop-ui.service`:** proces Electron na `DISPLAY=:0` (w przypadku zakończenia jednostki `--collect` uruchamia się ją ponownie przez `systemd-run --user --unit=jarvis-desktop-ui --collect`).
- **Narzędzia lokalne X11:** `wmctrl`, `xdotool`, `tesseract` (`pol` + `eng`), `ffmpeg`, `sqlite3`, `Google Chrome 159` jako domyślna przeglądarka do OAuth i automatyzacji.

## Pakowanie Electron (`app.asar` vs `extraResources`)
Twardy niezmiennik repozytorium: żaden plik trafiający do `app.asar` (`main.cjs`, `browser-operator.cjs`, `doc-brain-fts5.cjs`, `downloads-guardian.cjs`, `browser-bridge-installer.cjs`, `tailscale-mesh.cjs`) nie może zawierać gołego `require("./linux-system.cjs")`, ponieważ `linux-system.cjs` jest pakowany do `extraResources/laptop-bridge`.
